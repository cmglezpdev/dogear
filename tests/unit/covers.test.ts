import { afterEach, beforeEach, expect, test } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { LibraryDatabase, migrations } from '@main/database'
import { Library } from '@main/library'
import { serveBook } from '@main/protocol'
import { BookIdSchema, CoverSchema, coverUrl } from '@shared/contracts'

let directory: string
let db: LibraryDatabase
let library: Library
const image = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9])

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-covers-'))
  db = new LibraryDatabase(join(directory, 'dogear.db'))
  library = new Library(db, directory)
})

afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})

test('migration 5 preserves milestone 4 books and marks their covers pending', () => {
  const path = join(directory, 'm3.db')
  const old = new DatabaseSync(path)
  const id = BookIdSchema.parse('a'.repeat(64))

  for (const migration of migrations.slice(0, 4)) old.exec(migration)
  old.exec('PRAGMA user_version = 4')

  old
    .prepare(
      "INSERT INTO books (id,format,title,file_name,added_at,progress,total_pages) VALUES (?, 'pdf', 'Previous book', 'old.pdf', '2026-01-01', 0.5, 8)",
    )
    .run(id)

  old.close()
  const upgraded = new LibraryDatabase(path)

  try {
    expect(upgraded.require(id)).toMatchObject({
      title: 'Previous book',
      progress: 0.5,
      cover: 'pending',
    })
  } finally {
    upgraded.close()
  }

  const raw = new DatabaseSync(path)

  try {
    expect(raw.prepare('PRAGMA user_version').get()?.user_version).toBe(migrations.length)
    expect(() => raw.prepare("UPDATE books SET cover = 'invalid'").run()).toThrow()
  } finally {
    raw.close()
  }
})

test('a cover is stored once, survives a restart, and subsequent saves are no-ops', async () => {
  const book = await library.importFile(resolve('tests/fixtures/walk.pdf'))

  expect(book.cover).toBe('pending')
  const saved = await library.saveCover(book.id, image)

  expect(saved.cover).toBe('ready')
  expect(new Uint8Array(await readFile(library.coverPath(book.id)))).toEqual(image)
  expect(await library.saveCover(book.id, null)).toEqual(saved)
  expect(await library.saveCover(book.id, new Uint8Array([0xff, 0xd8, 0xff, 1]))).toEqual(saved)
  expect(new Uint8Array(await readFile(library.coverPath(book.id)))).toEqual(image)
  expect(await readdir(join(library.folder, book.id))).toEqual(['book.pdf', 'cover.jpg'])

  db.close()
  db = new LibraryDatabase(join(directory, 'dogear.db'))
  expect(db.require(book.id)).toEqual(saved)
})

test('a missing cover becomes none and cannot be replaced by a later save', async () => {
  const book = await library.importFile(resolve('tests/fixtures/garden.epub'))
  const saved = await library.saveCover(book.id, null)

  expect(saved.cover).toBe('none')
  expect(await library.saveCover(book.id, image)).toEqual(saved)
  expect(await readdir(join(library.folder, book.id))).toEqual(['book.epub'])
  expect((await serveBook(new Request(coverUrl(book.id)), library)).status).toBe(404)
})

test('a ready cover whose file is missing or empty goes back to pending at launch', async () => {
  const kept = await library.importFile(resolve('tests/fixtures/walk.pdf'))
  const deleted = await library.importFile(resolve('tests/fixtures/garden.epub'))
  const emptied = await library.importFile(resolve('tests/fixtures/cover.epub'))

  for (const book of [kept, deleted, emptied]) await library.saveCover(book.id, image)

  await rm(library.coverPath(deleted.id))
  await writeFile(library.coverPath(emptied.id), new Uint8Array())
  await library.checkCovers()

  expect(db.require(kept.id).cover).toBe('ready')
  expect(db.require(deleted.id).cover).toBe('pending')
  expect(db.require(emptied.id).cover).toBe('pending')
  expect((await library.saveCover(deleted.id, image)).cover).toBe('ready')
  expect(new Uint8Array(await readFile(library.coverPath(deleted.id)))).toEqual(image)
})

test('concurrent cover resolutions converge on the first save', async () => {
  const book = await library.importFile(resolve('tests/fixtures/walk.pdf'))

  const [first, second] = await Promise.all([
    library.saveCover(book.id, image),
    library.saveCover(book.id, null),
  ])

  expect(first.cover).toBe('ready')
  expect(second).toEqual(first)
  expect(new Uint8Array(await readFile(library.coverPath(book.id)))).toEqual(image)
})

test('cover input accepts bounded JPEG bytes or null and rejects other payloads', () => {
  const id = BookIdSchema.parse('b'.repeat(64))

  expect(CoverSchema.safeParse({ id, image }).success).toBe(true)
  expect(CoverSchema.safeParse({ id, image: null }).success).toBe(true)

  for (const invalid of [
    new Uint8Array(),
    new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    [255, 216, 255],
    'jpeg',
  ])
    expect(CoverSchema.safeParse({ id, image: invalid }).success).toBe(false)

  const oversized = new Uint8Array(2 * 1024 * 1024 + 1)

  oversized.set(image)
  expect(CoverSchema.safeParse({ id, image: oversized }).success).toBe(false)
})

test('cover protocol hides pending images and serves ready JPEGs with range and HEAD support', async () => {
  const book = await library.importFile(resolve('tests/fixtures/walk.pdf'))
  const url = coverUrl(book.id)

  expect((await serveBook(new Request(url), library)).status).toBe(404)
  await library.saveCover(book.id, image)
  const response = await serveBook(new Request(url), library)

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('image/jpeg')
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(image)
  const range = await serveBook(new Request(url, { headers: { Range: 'bytes=0-2' } }), library)

  expect(range.status).toBe(206)
  expect(range.headers.get('Content-Range')).toBe(`bytes 0-2/${image.length}`)
  expect(new Uint8Array(await range.arrayBuffer())).toEqual(image.slice(0, 3))
  const head = await serveBook(new Request(url, { method: 'HEAD' }), library)

  expect(head.status).toBe(200)
  expect(head.headers.get('Content-Length')).toBe(String(image.length))
  expect(await head.text()).toBe('')
})

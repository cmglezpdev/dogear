import { afterEach, beforeEach, expect, test } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { LibraryDatabase, migrations } from '@main/database'
import { Library } from '@main/library'
import { AnnotationDraftSchema, type AnnotationDraft } from '@shared/contracts'

const removeDetails = Array.from(
  migrations[6].matchAll(/ADD COLUMN (\w+)/g),
  ([, column]) => `ALTER TABLE books DROP COLUMN ${column};`,
).join('')

let directory: string
let db: LibraryDatabase

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-annotations-'))
  db = new LibraryDatabase(join(directory, 'dogear.db'))
})

afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})

test('every mark round-trips, updates and deletes with its book', async () => {
  const library = new Library(db, directory)
  const pdf = await library.importFile(resolve('tests/fixtures/walk.pdf'))
  const epub = await library.importFile(resolve('tests/fixtures/garden.epub'))

  const common = {
    color: 'yellow',
    body: '**Mi comentario** con [enlace](https://example.com)',
  } as const

  const drafts: AnnotationDraft[] = [
    {
      ...common,
      book_id: pdf.id,
      locator: { kind: 'pdf', page: 2 },
      mark: {
        type: 'highlight',
        quote: 'Un paseo',
        rects: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.02 }],
      },
    },
    {
      ...common,
      book_id: pdf.id,
      locator: { kind: 'pdf', page: 1 },
      mark: { type: 'note', point: { x: 0.4, y: 0.5 } },
    },
    { ...common, book_id: pdf.id, locator: { kind: 'pdf', page: 1 }, mark: { type: 'note' } },
    {
      ...common,
      book_id: pdf.id,
      locator: { kind: 'pdf', page: 1 },
      mark: {
        type: 'ink',
        strokes: [
          {
            points: [
              { x: 0.1, y: 0.2 },
              { x: 0.3, y: 0.4 },
            ],
            width: 0.003,
          },
        ],
      },
    },
    {
      ...common,
      book_id: epub.id,
      locator: { kind: 'epub', cfi: 'epubcfi(/6/2!/4/2,/1:0,/1:8)' },
      mark: { type: 'highlight', quote: 'El umbral' },
    },
    {
      ...common,
      book_id: epub.id,
      locator: { kind: 'epub', cfi: 'epubcfi(/6/2!/4/2)' },
      mark: { type: 'note' },
    },
  ]

  const created = drafts.map((draft) => db.createAnnotation(AnnotationDraftSchema.parse(draft)))

  db.close()
  db = new LibraryDatabase(join(directory, 'dogear.db'))

  expect([...db.listAnnotations(pdf.id), ...db.listAnnotations(epub.id)]).toEqual(
    expect.arrayContaining(created),
  )

  const updated = db.updateAnnotation({ ...created[0], color: 'blue', body: 'Revisado' })

  expect(updated.created_at).toBe(created[0].created_at)
  expect(db.listAnnotations(pdf.id).find((item) => item.id === updated.id)).toEqual(updated)
  expect(db.require(pdf.id).note_count).toBe(4)

  db.deleteAnnotation(pdf.id, created[1].id)
  expect(db.require(pdf.id).note_count).toBe(3)

  const raw = new DatabaseSync(join(directory, 'dogear.db'))

  raw.exec('PRAGMA foreign_keys = ON')
  raw.prepare('DELETE FROM books WHERE id = ?').run(pdf.id)

  expect(
    raw.prepare('SELECT count(*) AS n FROM annotations WHERE book_id = ?').get(pdf.id)?.n,
  ).toBe(0)

  raw.close()

  expect(db.listAnnotations(epub.id)).toHaveLength(2)
  expect(() => db.createAnnotation({ ...drafts[5], book_id: pdf.id })).toThrow()
})

test('schemas reject EPUB ink or geometry, blank quotes, and unnormalised geometry', () => {
  const base = {
    book_id: 'a'.repeat(64),
    color: 'yellow',
    body: '',
    locator: { kind: 'epub', cfi: 'epubcfi(/6/2)' },
  }

  for (const mark of [
    {
      type: 'ink',
      strokes: [
        {
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.2, y: 0.2 },
          ],
          width: 0.01,
        },
      ],
    },
    { type: 'highlight', quote: 'Text', rects: [{ x: 0, y: 0, width: 0.1, height: 0.1 }] },
    { type: 'note', point: { x: 0.1, y: 0.1 } },
    { type: 'highlight', quote: '' },
    { type: 'highlight', quote: '  ' },
    { type: 'highlight' },
  ])
    expect(AnnotationDraftSchema.safeParse({ ...base, mark }).success).toBe(false)

  for (const rects of [
    [],
    [{ x: 1.1, y: 0, width: 0.1, height: 0.1 }],
    [{ x: 0.9, y: 0, width: 0.2, height: 0.1 }],
  ])
    expect(
      AnnotationDraftSchema.safeParse({
        ...base,
        locator: { kind: 'pdf', page: 1 },
        mark: { type: 'highlight', quote: 'Text', rects },
      }).success,
    ).toBe(false)
})

test('main rejects an annotation anchored to another format or beyond the final page', async () => {
  const book = await new Library(db, directory).importFile(resolve('tests/fixtures/walk.pdf'))
  const common = { book_id: book.id, color: 'yellow', body: '', mark: { type: 'note' } } as const

  expect(() =>
    db.createAnnotation({ ...common, locator: { kind: 'epub', cfi: 'epubcfi(/6/2)' } }),
  ).toThrow('format')

  expect(() => db.createAnnotation({ ...common, locator: { kind: 'pdf', page: 999 } })).toThrow(
    'Page',
  )
})

test('migration 2 preserves an existing milestone 1 book and progress', async () => {
  const book = await new Library(db, directory).importFile(resolve('tests/fixtures/walk.pdf'))

  db.save({ id: book.id, locator: { kind: 'pdf', page: 5 }, progress: 0.57, totalPages: 8 })
  const saved = db.require(book.id)

  db.close()

  // Reconstruct the exact milestone 1 database state, retaining its books table.
  const old = new DatabaseSync(join(directory, 'dogear.db'))

  old.exec(removeDetails)

  old.exec(
    'DROP TABLE settings; ALTER TABLE books DROP COLUMN cover; DROP TABLE reading_sessions; DROP TABLE page_visits; DROP TABLE annotations; PRAGMA user_version = 1;',
  )

  old.close()
  db = new LibraryDatabase(join(directory, 'dogear.db'))

  expect(db.require(book.id)).toEqual(saved)
  expect(db.listAnnotations(book.id)).toEqual([])
})

test('migration 4 removes colour labels and preserves milestone 3 annotations', async () => {
  const book = await new Library(db, directory).importFile(resolve('tests/fixtures/walk.pdf'))

  const annotation = db.createAnnotation({
    book_id: book.id,
    locator: { kind: 'pdf', page: 1 },
    color: 'green',
    body: 'Conservar esta nota',
    mark: { type: 'note' },
  })

  db.close()
  const path = join(directory, 'dogear.db')
  const old = new DatabaseSync(path)

  // Restore the table and seed from migration 2 to reconstruct version 3.
  old.exec(migrations[1].slice(migrations[1].indexOf('CREATE TABLE color_labels')))
  old.exec(removeDetails)
  old.exec('DROP TABLE settings; ALTER TABLE books DROP COLUMN cover; PRAGMA user_version = 3')
  expect(old.prepare('SELECT count(*) AS n FROM color_labels').get()?.n).toBe(1)
  old.close()

  db = new LibraryDatabase(path)
  expect(db.listAnnotations(book.id)).toEqual([annotation])

  const raw = new DatabaseSync(path)

  try {
    expect(raw.prepare('PRAGMA user_version').get()?.user_version).toBe(migrations.length)

    expect(
      raw.prepare("SELECT name FROM sqlite_master WHERE name = 'color_labels'").get(),
    ).toBeUndefined()
  } finally {
    raw.close()
  }
})

import { afterEach, beforeEach, expect, test } from 'vitest'
import { mkdtemp, readFile, rm, copyFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { LibraryDatabase } from '../../src/main/database'
import { Library } from '../../src/main/library'
import { serveBook } from '../../src/main/protocol'
let directory: string
let db: LibraryDatabase
let library: Library
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-unit-'))
  db = new LibraryDatabase(join(directory, 'dogear.db'))
  library = new Library(db, directory)
})
afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})
test('migrations create an empty database and reopen without losing books', async () => {
  expect(db.list()).toEqual([])
  const book = await library.importFile(resolve('tests/fixtures/walk.pdf'))
  db.close()
  db = new LibraryDatabase(join(directory, 'dogear.db'))
  expect(db.list()).toEqual([book])
})
test.each(['walk.pdf', 'garden.epub'])(
  'import copies %s and reimport is a no-op after source deletion',
  async (fixture) => {
    const source = join(directory, fixture)
    await copyFile(resolve('tests/fixtures', fixture), source)
    const book = await library.importFile(source)
    expect(await readFile(library.path(book.id))).toEqual(await readFile(source))
    expect(await library.importFile(source)).toEqual(book)
    await rm(source)
    expect((await readFile(library.path(book.id))).byteLength).toBeGreaterThan(0)
    expect(db.list()).toHaveLength(1)
    expect(await readdir(library.folder)).toEqual([book.id])
    expect(book.title).not.toBe(fixture)
    expect(book.author).toBe('Dogear')
  },
)
test('PDF and EPUB progress round-trip through a database restart', async () => {
  const pdf = await library.importFile(resolve('tests/fixtures/walk.pdf'))
  const epub = await library.importFile(resolve('tests/fixtures/garden.epub'))
  db.save({ id: pdf.id, locator: { kind: 'pdf', page: 5 }, progress: 0.5, totalPages: 8 })
  db.save({ id: epub.id, locator: { kind: 'epub', cfi: 'epubcfi(/6/4!/4/2)' }, progress: 0.4 })
  db.close()
  db = new LibraryDatabase(join(directory, 'dogear.db'))
  expect(db.require(pdf.id)).toMatchObject({
    locator: { kind: 'pdf', page: 5 },
    progress: 0.5,
    total_pages: 8,
  })
  expect(db.require(epub.id)).toMatchObject({
    locator: { kind: 'epub', cfi: 'epubcfi(/6/4!/4/2)' },
    progress: 0.4,
    total_pages: null,
  })
  expect(() =>
    db.save({ id: pdf.id, locator: { kind: 'epub', cfi: 'invalid' }, progress: 0.1 }),
  ).toThrow()
  expect(() => db.save({ id: pdf.id, locator: { kind: 'pdf', page: 99 }, progress: 0.1 })).toThrow()
})
test('book protocol serves byte ranges and rejects invalid locations', async () => {
  const book = await library.importFile(resolve('tests/fixtures/walk.pdf'))
  const url = `dogear://book/${book.id}`
  const response = await serveBook(new Request(url, { headers: { Range: 'bytes=0-3' } }), library)
  expect(response.status).toBe(206)
  expect(await response.text()).toBe('%PDF')
  expect(response.headers.get('Content-Range')).toMatch(/^bytes 0-3\//)
  expect(
    (await serveBook(new Request(url, { headers: { Range: 'bytes=999999999-' } }), library)).status,
  ).toBe(416)
  expect((await serveBook(new Request('dogear://book/../dogear.db'), library)).status).toBe(404)
})

test('concurrent identical imports converge on one book and one stored copy', async () => {
  const source = resolve('tests/fixtures/walk.pdf')
  const [first, second] = await Promise.all([
    library.importFile(source),
    library.importFile(source),
  ])
  expect(first).toEqual(second)
  expect(db.list()).toHaveLength(1)
  expect(await readdir(library.folder)).toEqual([first.id])
})
test('a book whose metadata cannot be read still imports under its file name', async () => {
  const source = join(directory, 'Protected Book.pdf')
  await writeFile(source, '%PDF-1.7\nnot a parseable document')
  const book = await library.importFile(source)
  expect(book).toMatchObject({ title: 'Protected Book', author: null, total_pages: null })
  expect(await readFile(library.path(book.id))).toEqual(await readFile(source))
})

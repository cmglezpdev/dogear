import { afterEach, beforeEach, expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { LibraryDatabase } from '@main/database'
import { exportFileName } from '@main/export/fileName'
import { Library } from '@main/library'
import { detailsOf, type ExportOptions } from '@shared/contracts'

let directory: string
let db: LibraryDatabase
let library: Library

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-export-unit-'))
  db = new LibraryDatabase(join(directory, 'dogear.db'))
  library = new Library(db, directory)
})

afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})

const all: ExportOptions = {
  highlights: true,
  notes: true,
  drawings: true,
  colors: ['yellow', 'red', 'green', 'blue'],
}

const heading = {
  locator: { kind: 'epub' as const, cfi: 'epubcfi(/6/2!/4/2,/1:0,/1:9)' },
  mark: { type: 'highlight' as const, quote: 'El umbral' },
}

test.each(['walk.pdf', 'garden.epub'])(
  '%s without changes exports as the same file',
  async (name) => {
    const source = resolve('tests/fixtures', name)
    const book = await library.importFile(source)
    const destination = join(directory, `copy-${name}`)

    await expect(library.exportBook(book.id, all, destination)).resolves.toEqual({
      status: 'saved',
      file_name: `copy-${name}`,
      unplaced: 0,
    })

    expect(await readFile(destination)).toEqual(await readFile(source))
  },
)

test('an export with marks leaves the stored book as it was', async () => {
  const pdf = await library.importFile(resolve('tests/fixtures/walk.pdf'))
  const epub = await library.importFile(resolve('tests/fixtures/garden.epub'))

  db.createAnnotation({
    book_id: pdf.id,
    color: 'yellow',
    body: 'Note',
    locator: { kind: 'pdf', page: 2 },
    mark: { type: 'note' },
  })

  db.createAnnotation({ book_id: epub.id, color: 'yellow', body: 'Note', ...heading })

  for (const book of [pdf, epub]) {
    const destination = join(directory, `out.${book.format}`)

    await expect(library.exportBook(book.id, all, destination)).resolves.toMatchObject({
      unplaced: 0,
    })

    const stored = await readFile(library.path(book.id))

    expect(await readFile(destination)).not.toEqual(stored)
    expect(createHash('sha256').update(stored).digest('hex')).toBe(book.id)
    expect(await readdir(join(library.folder, book.id))).toEqual([`book.${book.format}`])
  }

  const written = await PDFDocument.load(await readFile(join(directory, 'out.pdf')))

  expect(written.getPage(0).node.Annots()?.size() ?? 0).toBe(0)
  expect(written.getPage(1).node.Annots()?.size()).toBe(1)
})

test.each(['walk.pdf', 'garden.epub'])(
  'the details edited in %s are in its export, with and without marks, even during a save',
  async (name) => {
    const book = await library.importFile(resolve('tests/fixtures', name))
    const details = { ...detailsOf(book), title: 'Edited', author: 'Ada, Bo', series: 'Saga' }

    const importExport = async (file: string) => {
      const folder = await mkdtemp(join(directory, 'other-'))
      const other = new LibraryDatabase(join(folder, 'dogear.db'))

      try {
        return detailsOf(await new Library(other, folder).importFile(join(directory, file)))
      } finally {
        other.close()
      }
    }

    const saving = library.saveDetails(book.id, details)

    await library.exportBook(book.id, all, join(directory, `plain-${name}`))
    await saving

    db.createAnnotation({
      book_id: book.id,
      color: 'yellow',
      body: 'Note',
      ...(book.format === 'epub'
        ? heading
        : { locator: { kind: 'pdf', page: 1 }, mark: { type: 'note' } }),
    })

    await expect(
      library.exportBook(book.id, all, join(directory, `marked-${name}`)),
    ).resolves.toMatchObject({ unplaced: 0 })

    expect(await importExport(`plain-${name}`)).toEqual(details)
    expect(await importExport(`marked-${name}`)).toEqual(details)
  },
)

test('an export never writes into the library folder', async () => {
  const book = await library.importFile(resolve('tests/fixtures/garden.epub'))
  const linked = join(directory, 'linked')
  const dotted = join(library.folder, '..exports')

  // Windows allows a junction to a folder without the right to make symbolic links.
  await symlink(library.folder, linked, 'junction')
  await mkdir(dotted)

  for (const destination of [
    library.path(book.id),
    join(library.folder, 'new.epub'),
    join(linked, 'new.epub'),
    join(dotted, 'new.epub'),
  ])
    await expect(library.exportBook(book.id, all, destination)).rejects.toThrow(
      'Choose a folder outside the Dogear library.',
    )

  expect((await readdir(library.folder)).sort()).toEqual(['..exports', book.id])
  expect(await readdir(dotted)).toEqual([])
})

test('an export replaces a link and never writes through it', async () => {
  const book = await library.importFile(resolve('tests/fixtures/garden.epub'))
  const stored = library.path(book.id)

  db.createAnnotation({ book_id: book.id, color: 'yellow', body: 'Note', ...heading })

  const names = ['hard.epub']

  await link(stored, join(directory, 'hard.epub'))

  // Windows gives the right to make symbolic links only to administrators and Developer Mode.
  if (process.platform !== 'win32') {
    names.push('symbolic.epub', 'dangling.epub')
    await symlink(stored, join(directory, 'symbolic.epub'))
    await symlink(join(library.folder, 'missing.epub'), join(directory, 'dangling.epub'))
  }

  for (const name of names) {
    await library.exportBook(book.id, all, join(directory, name))

    const bytes = await readFile(stored)

    expect(createHash('sha256').update(bytes).digest('hex'), name).toBe(book.id)
    expect(await readFile(join(directory, name)), name).not.toEqual(bytes)
  }

  expect(await readdir(library.folder)).toEqual([book.id])
})

test('an export that cannot be written leaves nothing behind, and names no path', async () => {
  const book = await library.importFile(resolve('tests/fixtures/garden.epub'))
  const destination = join(directory, 'taken.epub')

  // A folder with that name makes the last step fail
  await mkdir(destination)
  const before = await readdir(directory)

  await expect(library.exportBook(book.id, all, destination)).rejects.toThrow(
    /^Dogear cannot write to that folder, or the disk is full\.$/,
  )

  expect(await readdir(directory)).toEqual(before)

  await rm(library.folder, { recursive: true })

  await expect(library.exportBook(book.id, all, join(directory, 'out.epub'))).rejects.toThrow(
    /^The library folder is missing\.$/,
  )
})

test('a failed export leaves the file it would replace, and names no path', async () => {
  const source = join(directory, 'Protected.pdf')
  const destination = join(directory, 'earlier.pdf')

  await writeFile(source, '%PDF-1.7\nnot a parseable document')
  await writeFile(destination, 'earlier')
  const book = await library.importFile(source)

  // Nothing to write is still an exact copy
  await library.exportBook(book.id, all, join(directory, 'copy.pdf'))
  expect(await readFile(join(directory, 'copy.pdf'))).toEqual(await readFile(source))

  db.createAnnotation({
    book_id: book.id,
    color: 'yellow',
    body: 'Note',
    locator: { kind: 'pdf', page: 1 },
    mark: { type: 'note' },
  })

  await expect(library.exportBook(book.id, all, destination)).rejects.toThrow('This PDF is damaged')
  expect(await readFile(destination, 'utf8')).toBe('earlier')

  await expect(
    library.exportBook(book.id, { ...all, notes: false }, join(directory, 'missing', 'out.pdf')),
  ).rejects.toThrow('That folder no longer exists.')
})

test.each([
  ['AC/DC: a "history"?', 'AC DC a history.pdf'],
  ['..hidden', 'hidden.pdf'],
  [' / ', 'Book.pdf'],
  ['Un paseo entre páginas', 'Un paseo entre páginas.pdf'],
  ['語'.repeat(100), `${'語'.repeat(66)}.pdf`],
])('the suggested file name for %j is safe', (title, name) => {
  expect(exportFileName({ title, format: 'pdf' })).toBe(name)
})

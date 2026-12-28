import { afterEach, beforeEach, expect, test } from 'vitest'
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { LibraryDatabase } from '@main/database'
import { Library } from '@main/library'
import { KeyStore } from '@main/translation/keys'
import { detailsOf } from '@shared/contracts'

let directory: string
let db: LibraryDatabase
let library: Library

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-replace-'))
  db = new LibraryDatabase(join(directory, 'dogear.db'))
  library = new Library(db, directory)
})

afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})

// Windows refuses to replace a file while another program, or the book protocol, has it open.
async function whileOpen<T>(path: string, replace: () => Promise<T>): Promise<T> {
  const handle = await open(path, 'r')
  const closed = new Promise((done) => setTimeout(done, 150)).then(() => handle.close())

  try {
    return await replace()
  } finally {
    await closed
  }
}

test('saving details waits for a short read of the stored book', async () => {
  const book = await library.importFile(resolve('tests/fixtures/garden.epub'))
  const before = await readFile(library.path(book.id))

  const { file } = await whileOpen(library.path(book.id), () =>
    library.saveDetails(book.id, { ...detailsOf(book), title: 'Edited' }),
  )

  expect(file).toBe('written')
  expect(await readFile(library.path(book.id))).not.toEqual(before)
})

test('an export waits for a short read of the file it replaces', async () => {
  const source = resolve('tests/fixtures/walk.pdf')
  const book = await library.importFile(source)
  const destination = join(directory, 'copy.pdf')

  await writeFile(destination, 'an older copy')

  await whileOpen(destination, () =>
    library.exportBook(
      book.id,
      { highlights: true, notes: true, drawings: true, colors: [] },
      destination,
    ),
  )

  expect(await readFile(destination)).toEqual(await readFile(source))
})

test('saving a key waits for a short read of the keys file', async () => {
  const keys = new KeyStore(directory, {
    isAvailable: async () => true,
    encrypt: async (text) => Buffer.from(text),
    decrypt: async (sealed) => sealed.toString(),
  })

  const credential = { baseUrl: 'https://example.com', key: 'sk-secret-4f9c' }

  await keys.save({ ...credential, provider: 'openai' })

  await whileOpen(join(directory, 'keys.json'), () =>
    keys.save({ ...credential, provider: 'anthropic' }),
  )

  expect(Object.keys(await keys.list()).sort()).toEqual(['anthropic', 'openai'])
})

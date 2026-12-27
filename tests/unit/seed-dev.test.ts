import { afterEach, beforeEach, expect, test } from 'vitest'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import type { Book } from '@shared/contracts'
import { dataFolder } from '@main/dataFolder'
import { LibraryDatabase } from '@main/database'
import { Library } from '@main/library'

const script = resolve('scripts/seed-dev.mjs')
const windows = process.platform === 'win32'

let directory: string
let home: string
let checkout: string
let installed: string
let copy: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-seed-'))
  home = join(directory, 'home')
  checkout = join(directory, 'checkout')
  installed = join(home, windows ? 'dogear' : 'Library/Application Support/dogear')
  copy = dataFolder({}, false, checkout)!

  await mkdir(home)
  await mkdir(checkout)
})

afterEach(() => rm(directory, { recursive: true, force: true }))

async function seed(userData?: string): Promise<void> {
  const env: NodeJS.ProcessEnv = { ...process.env, [windows ? 'APPDATA' : 'HOME']: home }

  delete env.DOGEAR_USER_DATA
  if (userData !== undefined) env.DOGEAR_USER_DATA = userData

  await promisify(execFile)(process.execPath, [script], { cwd: checkout, env })
}

// The open library keeps its rows in dogear.db-wal.
async function withRunningApp(
  run: (app: LibraryDatabase, library: Library, book: Book) => Promise<void>,
): Promise<void> {
  await mkdir(installed, { recursive: true })

  const app = new LibraryDatabase(join(installed, 'dogear.db'))

  try {
    const library = new Library(app, installed)

    await run(app, library, await library.importFile(resolve('tests/fixtures/walk.pdf')))
  } finally {
    app.close()
  }
}

function userVersion(folder: string): unknown {
  const db = new DatabaseSync(join(folder, 'dogear.db'), { readOnly: true })

  try {
    return db.prepare('PRAGMA user_version').get()?.user_version
  } finally {
    db.close()
  }
}

test('copies the books, their files and the database version while the installed app runs', () =>
  withRunningApp(async (_app, library, book) => {
    await writeFile(join(installed, 'Cookies'), 'browser data')
    await seed()

    expect(await readdir(checkout)).toEqual(['.dogear-dev'])
    expect((await readdir(copy)).sort()).toEqual(['dogear.db', 'library'])
    expect(userVersion(copy)).toBe(userVersion(installed))

    const db = new LibraryDatabase(join(copy, 'dogear.db'))

    try {
      expect(db.list()).toEqual([book])

      expect(await readFile(new Library(db, copy).path(book.id))).toEqual(
        await readFile(library.path(book.id)),
      )
    } finally {
      db.close()
    }
  }))

test('changes to the copy do not reach the installed app', () =>
  withRunningApp(async (app, library, book) => {
    const bytes = await readFile(library.path(book.id))

    await seed()

    const db = new LibraryDatabase(join(copy, 'dogear.db'))

    try {
      db.save({ id: book.id, locator: { kind: 'pdf', page: 5 }, progress: 0.5, totalPages: 8 })
      await writeFile(new Library(db, copy).path(book.id), 'changed')
    } finally {
      db.close()
    }

    expect(app.list()).toEqual([book])
    expect(await readFile(library.path(book.id))).toEqual(bytes)
  }))

// Windows gives the right to make symbolic links only to administrators and Developer Mode.
test.skipIf(windows)('a relative link in the copy does not lead to the installed app', () =>
  withRunningApp(async (_app, _library, book) => {
    await symlink(book.id, join(installed, 'library', 'linked'))
    await seed()

    expect(await realpath(join(copy, 'library', 'linked'))).toBe(
      await realpath(join(copy, 'library', book.id)),
    )
  }),
)

test('copies a closed app without adding files to its folder', async () => {
  await withRunningApp(async () => {})

  const before = await readdir(installed)

  await seed()

  expect(await readdir(installed)).toEqual(before)

  const db = new LibraryDatabase(join(copy, 'dogear.db'))

  try {
    expect(db.list()).toHaveLength(1)
  } finally {
    db.close()
  }
})

test('keeps an existing development library', () =>
  withRunningApp(async () => {
    await mkdir(copy)
    await writeFile(join(copy, 'mine'), 'kept')
    await seed()

    expect(await readdir(copy)).toEqual(['mine'])
  }))

test('replaces what an interrupted copy left behind', () =>
  withRunningApp(async () => {
    const partial = `${copy}.partial`

    await mkdir(join(partial, 'library'), { recursive: true })
    await writeFile(join(partial, 'dogear.db'), 'half a database')
    await writeFile(join(partial, 'library', 'stale'), 'half a book')
    await seed()

    expect(await readdir(checkout)).toEqual(['.dogear-dev'])
    expect(await readdir(join(copy, 'library'))).not.toContain('stale')
    expect(userVersion(copy)).toBe(userVersion(installed))
  }))

test('copies nothing when DOGEAR_USER_DATA names another folder', () =>
  withRunningApp(async () => {
    await seed(join(directory, 'other'))
    expect(await readdir(checkout)).toEqual([])
  }))

test('copies when DOGEAR_USER_DATA is empty, which the app treats as unset', () =>
  withRunningApp(async () => {
    await seed('')
    expect(existsSync(copy)).toBe(true)
  }))

test('copies nothing when the app is not installed', async () => {
  await seed()

  expect(await readdir(checkout)).toEqual([])
})

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

// The first `pnpm dev` in a checkout copies the installed app's library into `.dogear-dev/`, the
// folder that src/main/dataFolder.ts gives a development run. Delete that folder to copy again.
const target = resolve('.dogear-dev')
const installed = join(homedir(), 'Library/Application Support/dogear')
const database = join(installed, 'dogear.db')
const books = join(installed, 'library')

if (!process.env.DOGEAR_USER_DATA && !existsSync(target) && existsSync(database)) {
  const partial = `${target}.partial`

  await rm(partial, { recursive: true, force: true })
  await mkdir(partial, { mode: 0o700 })

  // Even a read-only connection creates dogear.db-wal and dogear.db-shm when the app is closed.
  // Without a dogear.db-wal the database file is complete, and `immutable` opens it alone.
  const source = pathToFileURL(database)

  if (!existsSync(`${database}-wal`)) source.searchParams.set('immutable', '1')

  // VACUUM INTO also copies the rows that the running app still holds in dogear.db-wal.
  const db = new DatabaseSync(source, { readOnly: true })

  try {
    db.prepare('VACUUM INTO ?').run(join(partial, 'dogear.db'))
  } finally {
    db.close()
  }

  // The books go after the database, so every book it lists has its file. On macOS `cp -c` makes
  // APFS clones that take no extra disk, which Node's own copy functions cannot do there.
  if (existsSync(books)) {
    const flags = process.platform === 'darwin' ? '-cR' : '-R'

    execFileSync('/bin/cp', [flags, books, join(partial, 'library')])
  }

  await rename(partial, target)
  console.log("Copied the installed app's library to .dogear-dev/.")
}

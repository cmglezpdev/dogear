// The Windows half of verify-updater.mjs: installs real builds with their own installer and proves
// what the in-app updater installs and what it refuses.
// Every build has its own app ID, name and feed, so nothing here can reach the installed Dogear or
// its library. The installer opens the app without this script's environment, so the library is in
// the default data folder of that name.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron, expect } from '@playwright/test'

const NAME = 'dogear-update-proof'
const PRODUCT = 'DogearUpdateProof'
const INSTALLED = '0.0.2'
const NEWER = '0.0.3'
const SLOW = { timeout: 120_000 }

assert(existsSync('out/main/index.js'), 'Run pnpm build first')

const kept = process.argv[2]
const scratch = kept ? resolve(kept) : await mkdtemp(join(tmpdir(), `${NAME}-`))
const feed = join(scratch, 'feed')

const home = join(process.env.LOCALAPPDATA, 'Programs', NAME)
const executable = join(home, `${PRODUCT}.exe`)
const uninstaller = join(home, `Uninstall ${PRODUCT}.exe`)
const downloads = join(process.env.LOCALAPPDATA, `${NAME}-updater`)
const userData = join(process.env.APPDATA, NAME)
// SQLite deletes it when the app closes the database.
const openDatabase = join(userData, 'dogear.db-wal')

// Feed

const server = createServer(async (request, response) => {
  const path = join(feed, basename(new URL(request.url, 'http://localhost').pathname))

  try {
    response.writeHead(200, { 'Content-Length': (await stat(path)).size })
    createReadStream(path).pipe(response)
  } catch {
    response.writeHead(404).end()
  }
})

await new Promise((done) => server.listen(0, '127.0.0.1', done))

const url = `http://127.0.0.1:${server.address().port}`

// Builds

const newKeys = () =>
  generateKeyPairSync('ed25519', {
    privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
    publicKeyEncoding: { format: 'der', type: 'spki' },
  })

const ours = newKeys()
const foreign = newKeys()

// Returns the feed of a build, signed as release.yml signs it.
async function sign(manifest, { privateKey, publicKey }) {
  execFileSync(
    process.execPath,
    ['scripts/sign-update.mjs', manifest, publicKey.toString('base64')],
    {
      env: { ...process.env, DOGEAR_UPDATE_KEY: privateKey },
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  )

  return readFile(manifest, 'utf8')
}

async function build(version) {
  const output = join(scratch, `build-${version}`)
  const config = join(scratch, `${version}.json`)

  await mkdir(scratch, { recursive: true })

  await writeFile(
    config,
    JSON.stringify({
      extends: resolve('electron-builder.yml'),
      appId: `io.github.cmglezpdev.${NAME}`,
      productName: PRODUCT,
      compression: 'store',
      directories: { output },
      extraMetadata: {
        name: NAME,
        version,
        updatePublicKey: ours.publicKey.toString('base64'),
      },
      publish: { provider: 'generic', url },
      releaseInfo: { releaseNotes: `### Features\n\n* Version ${version}\n` },
    }),
  )

  execFileSync(
    process.execPath,
    ['node_modules/electron-builder/cli.js', '--win', '--publish', 'never', '--config', config],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )

  const manifest = join(output, 'latest.yml')

  return {
    setup: join(output, `${PRODUCT}-${version}-x64-setup.exe`),
    foreignManifest: await sign(manifest, foreign),
    manifest: await sign(manifest, ours),
  }
}

async function serve(build, manifest = build.manifest) {
  await rm(feed, { recursive: true, force: true })
  await mkdir(feed, { recursive: true })
  await copyFile(build.setup, join(feed, basename(build.setup)))
  await writeFile(join(feed, 'latest.yml'), manifest)
}

// App

const powershell = (command) =>
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
  }).trim()

// Empty while the installer replaces the app.
const version = () =>
  existsSync(executable)
    ? powershell(`(Get-Item '${executable}' -ErrorAction Ignore).VersionInfo.FileVersion`)
    : ''

const processes = (filter) =>
  powershell(
    `Get-CimInstance Win32_Process | Where-Object { ${filter} } | ForEach-Object ProcessId`,
  )
    .split(/\s+/)
    .filter(Boolean)
    .map(Number)

// Without Electron's child processes.
const running = () =>
  processes(`$_.ExecutablePath -eq '${executable}' -and $_.CommandLine -notlike '*--type=*'`)

const installing = () => processes(`$_.ExecutablePath -like '${downloads}\\*'`)

async function stop() {
  for (const pid of running()) process.kill(pid)

  await expect.poll(running).toEqual([])
  await expect.poll(installing, SLOW).toEqual([])
}

const installedKeys = () =>
  powershell(
    `Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* | Where-Object DisplayName -like '${PRODUCT}*' | ForEach-Object PSChildName`,
  )

// Uninstalling removes everything except the library.
async function removeTraces() {
  if (existsSync(uninstaller)) {
    execFileSync(uninstaller, ['/S'])
    await expect.poll(() => existsSync(home), SLOW).toBe(false)
    await expect.poll(installedKeys, SLOW).toBe('')
    assert(!existsSync(downloads), 'The uninstaller left the downloaded updates')
  }

  await rm(userData, { recursive: true, force: true, maxRetries: 10 })
}

// Reading

const sessions = () => {
  const db = new DatabaseSync(join(userData, 'dogear.db'), { readOnly: true })

  try {
    return db.prepare('SELECT seconds FROM reading_sessions').all()
  } finally {
    db.close()
  }
}

// Leaves the timer running for less than the 15 seconds after which it first saves, so only closing
// the app can save the session.
async function read(app, page) {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, resolve('tests/fixtures/walk.pdf'))

  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.locator('.book-card').click()
  await page.getByRole('button', { name: 'Timer' }).click()
  await page.getByRole('radio', { name: 'Stopwatch' }).click()
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('timer', { name: 'Reading time' })).toHaveText('00:03')
  assert.deepEqual(sessions(), [])
}

function expectSavedSession() {
  const saved = sessions()

  assert.equal(saved.length, 1)
  assert(saved[0].seconds >= 3, `Saved only ${saved[0].seconds} seconds`)
}

// Scenarios

async function scenario(name, installed, check) {
  await removeTraces()
  execFileSync(installed.setup, ['/S'])
  assert.equal(version(), INSTALLED)

  const env = { ...process.env, DOGEAR_USER_DATA: userData, DOGEAR_BACKGROUND: '1' }

  delete env.ELECTRON_RUN_AS_NODE

  const app = await _electron.launch({ executablePath: executable, env })

  try {
    const page = await app.firstWindow()
    const popover = page.getByRole('dialog', { name: 'Dogear update' })

    await app.evaluate(({ app }) => app.emit('browser-window-focus'))
    await page.getByRole('button', { name: 'Update available' }).click()
    await popover.getByRole('button', { name: 'Download update' }).click()
    await check({ app, page, popover })
    console.log(`ok  ${name}`)
  } finally {
    await app.close().catch(() => {})
    await stop()
  }
}

async function ready(page, popover) {
  await expect(popover.getByRole('button', { name: 'Restart to update' })).toBeVisible(SLOW)
  assert.equal(version(), INSTALLED)
  await page.keyboard.press('Escape')
}

const refused =
  (message) =>
  async ({ app, popover }) => {
    await expect(popover.getByRole('status')).toHaveText(message, SLOW)
    await expect(popover.getByRole('button')).toHaveText('Try again')
    await app.close()
    // Gives a wrongly started installer time to appear.
    await sleep(3000)
    assert.deepEqual(installing(), [])
    assert.equal(version(), INSTALLED)
  }

try {
  const current = await build(INSTALLED)
  const newer = await build(NEWER)

  // Installs

  await serve(newer)

  await scenario(
    'saves the reading, installs an update and reopens on the same library',
    current,
    async ({ app, page, popover }) => {
      await ready(page, popover)
      await read(app, page)

      const [before] = running()

      // What Restart to update calls, from the open book.
      await page.evaluate('void window.dogear.installUpdate()')
      await expect.poll(version, SLOW).toBe(NEWER)
      await expect.poll(() => running().filter((pid) => pid !== before).length, SLOW).toBe(1)
      await expect.poll(() => existsSync(openDatabase), SLOW).toBe(true)
      expectSavedSession()
    },
  )

  await scenario(
    'saves the reading, installs on an ordinary quit and stays closed',
    current,
    async ({ app, page, popover }) => {
      await ready(page, popover)
      await read(app, page)
      await app.close()
      assert(!existsSync(openDatabase), 'The app quit without closing its database')
      expectSavedSession()
      await expect.poll(version, SLOW).toBe(NEWER)
      await expect.poll(installing, SLOW).toEqual([])
      // Gives a wrongly reopened app time to appear.
      await sleep(3000)
      assert.deepEqual(running(), [])
    },
  )

  // Refusals

  await serve(newer, newer.foreignManifest)

  await scenario(
    'refuses an update signed with another key',
    current,
    refused("The update isn't signed by Dogear."),
  )

  await serve(current, current.manifest.replace(/^version: .*/m, 'version: 0.0.9'))

  await scenario(
    'refuses an old signed installer that claims to be new',
    current,
    refused("The update isn't signed by Dogear."),
  )

  await serve(newer)

  const setup = join(feed, basename(newer.setup))
  const bytes = await readFile(setup)

  bytes[Math.floor(bytes.length / 2)] ^= 0xff
  await writeFile(setup, bytes)

  await scenario('refuses a damaged download', current, refused('The download was damaged.'))
} finally {
  await stop()
  await new Promise((done) => server.close(done))

  await removeTraces()

  if (!kept) await rm(scratch, { recursive: true, force: true })
}

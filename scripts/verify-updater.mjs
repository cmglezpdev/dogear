// Proves the in-app updater with real signed builds: what it installs and what it refuses.
// Usage: pnpm build && node scripts/verify-updater.mjs [scratch folder to keep]
// Every build has its own bundle ID, name, feed and data folder, so nothing here can reach the
// installed Dogear or its library. Windows has its own script, because everything around the window
// differs there: the installer, the feed, the folders and what an update is checked for.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron, expect } from '@playwright/test'

if (process.platform === 'win32') {
  await import('./verify-updater-windows.mjs')
  process.exit()
}

const NAME = 'dogear-update-proof'
const APP_ID = `io.github.cmglezpdev.${NAME}`
const INSTALLED = '0.0.2'

assert(existsSync('out/main/index.js'), 'Run pnpm build first')

const kept = process.argv[2]

const scratch = await realpath(
  kept
    ? (await mkdir(kept, { recursive: true }), resolve(kept))
    : await mkdtemp(join(tmpdir(), `${NAME}-`)),
)

const feed = join(scratch, 'feed')
const bundle = join(scratch, 'install/Dogear.app')
const executable = join(bundle, 'Contents/MacOS/Dogear')
const userData = join(scratch, 'userdata')

async function removeTraces() {
  for (const folder of [
    'Application Support',
    'Caches',
    'HTTPStorages',
    'Preferences',
    'Preferences/ByHost',
  ]) {
    const path = join(homedir(), 'Library', folder)

    for (const entry of existsSync(path) ? await readdir(path) : [])
      if (entry.includes(NAME)) await rm(join(path, entry), { recursive: true, force: true })
  }
}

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

async function build(version, signing) {
  const output = join(scratch, `build-${version}`)
  const config = join(scratch, `${version}.json`)

  await writeFile(
    config,
    JSON.stringify({
      extends: resolve('electron-builder.yml'),
      appId: APP_ID,
      directories: { output },
      extraMetadata: { name: NAME, version },
      publish: { provider: 'generic', url },
      releaseInfo: { releaseNotes: `### Features\n\n* Version ${version}\n` },
      mac: {
        target: [{ target: 'zip', arch: 'arm64' }],
        // Squirrel reopens the app through LaunchServices, which passes on no environment.
        extendInfo: { LSEnvironment: { DOGEAR_USER_DATA: userData, DOGEAR_BACKGROUND: '1' } },
      },
    }),
  )

  execFileSync(
    'pnpm',
    ['exec', 'electron-builder', '--mac', '--publish', 'never', '--config', config],
    {
      env: { ...process.env, DOGEAR_SIGNING_DIR: signing },
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  )

  return {
    app: join(output, 'mac-arm64/Dogear.app'),
    zip: join(output, `Dogear-${version}-arm64.zip`),
    manifest: await readFile(join(output, 'latest-mac.yml'), 'utf8'),
  }
}

function certificate(name) {
  const directory = join(scratch, name)

  if (!existsSync(directory))
    execFileSync('scripts/create-signing-cert.sh', [directory], { stdio: 'ignore' })

  return directory
}

// App

const version = () =>
  execFileSync(
    '/usr/libexec/PlistBuddy',
    ['-c', 'Print :CFBundleShortVersionString', join(bundle, 'Contents/Info.plist')],
    { encoding: 'utf8' },
  ).trim()

const running = () =>
  execFileSync('ps', ['-axo', 'pid=,comm='], { encoding: 'utf8' })
    .split('\n')
    .map((line) => /^\s*(\d+) (.*)$/.exec(line))
    .filter((match) => match?.[2] === executable)
    .map((match) => Number(match[1]))

// ShipIt outlives the app while it replaces the bundle.
const installing = () =>
  execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8' }).includes(`${APP_ID}.ShipIt`)

async function stop() {
  for (const pid of running()) process.kill(pid, 'SIGKILL')

  await expect.poll(running).toEqual([])
  await expect.poll(installing, { timeout: 60_000 }).toBe(false)
}

async function serve(build, manifest = build.manifest) {
  await rm(feed, { recursive: true, force: true })
  await mkdir(feed, { recursive: true })
  await copyFile(build.zip, join(feed, basename(build.zip)))
  await writeFile(join(feed, 'latest-mac.yml'), manifest)
}

async function scenario(name, installed, check) {
  await removeTraces()

  for (const folder of [userData, join(scratch, 'install')])
    await rm(folder, { recursive: true, force: true })

  execFileSync('ditto', [installed.app, bundle])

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

const refused =
  (message) =>
  async ({ popover }) => {
    await expect(popover.getByRole('status')).toHaveText(message, { timeout: 60_000 })
    await expect(popover.getByRole('button')).toHaveText('Try again')
    assert.equal(version(), INSTALLED)
  }

const ready = (popover) =>
  expect(popover.getByRole('button', { name: 'Restart to update' })).toBeVisible({
    timeout: 60_000,
  })

try {
  const ours = certificate('signing')
  const older = await build('0.0.1', ours)
  const current = await build(INSTALLED, ours)
  const newer = await build('0.0.3', ours)
  const foreign = await build('0.0.4', certificate('other-signing'))

  // Installs

  await serve(newer)

  await scenario('installs a signed update and reopens', current, async ({ popover }) => {
    await ready(popover)
    assert.equal(version(), INSTALLED)
    const [before] = running()

    await popover.getByRole('button', { name: 'Restart to update' }).click()
    await expect.poll(version, { timeout: 60_000 }).toBe('0.0.3')

    await expect
      .poll(() => running().filter((pid) => pid !== before).length, { timeout: 60_000 })
      .toBe(1)

    const [after] = running()

    await expect
      .poll(() => execFileSync('lsof', ['-p', String(after)], { encoding: 'utf8' }))
      .toContain(join(userData, 'dogear.db'))

    execFileSync('codesign', ['--verify', '--deep', '--strict', bundle])
  })

  await scenario(
    'installs on an ordinary quit and stays closed',
    current,
    async ({ app, popover }) => {
      await ready(popover)
      await app.close()
      await expect.poll(version, { timeout: 60_000 }).toBe('0.0.3')
      await expect.poll(installing, { timeout: 60_000 }).toBe(false)
      // Gives a wrongly reopened app time to appear.
      await sleep(3000)
      assert.deepEqual(running(), [])
    },
  )

  // Refusals

  await serve(foreign)

  await scenario(
    'refuses an update signed with another certificate',
    current,
    refused("The update isn't signed by Dogear."),
  )

  await serve(older, older.manifest.replace(/^version: .*/m, 'version: 0.0.9'))

  await scenario(
    'refuses an old signed build that claims to be new',
    current,
    refused('The update is older than the version you have.'),
  )

  await serve(newer)

  const zip = join(feed, basename(newer.zip))
  const bytes = await readFile(zip)

  bytes[Math.floor(bytes.length / 2)] ^= 0xff
  await writeFile(zip, bytes)

  await scenario('refuses a damaged download', current, refused('The download was damaged.'))
} finally {
  await stop()
  await new Promise((done) => server.close(done))

  await removeTraces()

  if (!kept) await rm(scratch, { recursive: true, force: true })
}

import { EventEmitter } from 'node:events'
import { generateKeyPairSync } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { UpdateStatus } from '@shared/contracts'
import { createUpdater } from '@main/updater'
import { signFeed } from '@main/updateSignature'

const mocks = vi.hoisted(() => ({
  app: { isPackaged: true, exe: '' },
  events: null as unknown as EventEmitter,
  quit: () => {},
  updaterReads: 0,
  updater: null as unknown as EventEmitter,
  squirrel: null as unknown as EventEmitter,
}))

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return mocks.app.isPackaged
    },
    getPath: () => mocks.app.exe,
    getVersion: () => '0.1.0',
    once: (event: string, listener: () => void) => mocks.events.once(event, listener),
    quit: () => mocks.quit(),
  },
  get autoUpdater() {
    return mocks.squirrel
  },
}))

vi.mock('electron-updater', () => ({
  get autoUpdater() {
    mocks.updaterReads++

    return mocks.updater
  },
}))

const release = { version: '0.2.0', notes: [{ title: 'Features', items: ['Updates'] }] }
const found = { version: '0.2.0', releaseNotes: '### Features\n\n* Updates\n' }
const feed = { ...found, files: [{ url: 'setup.exe', sha512: 'abc=' }] }
const MINUTE = 60_000

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
  publicKeyEncoding: { format: 'pem', type: 'spki' },
})

const signedFeed = { ...feed, signature: signFeed(feed, privateKey) }

let directory: string
let now: number
let checkForUpdates: ReturnType<typeof vi.fn>
let downloadUpdate: ReturnType<typeof vi.fn>
let quitAndInstall: ReturnType<typeof vi.fn>
let validate: ReturnType<typeof vi.fn>
let log: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'dogear-updater-'))
  mkdirSync(join(directory, 'Dogear.app/Contents/MacOS'), { recursive: true })
  now = Date.parse('2026-03-10T09:00:00.000Z')
  checkForUpdates = vi.fn(async () => null)
  downloadUpdate = vi.fn(async () => [])
  quitAndInstall = vi.fn()
  validate = vi.fn()
  log = vi.spyOn(console, 'error').mockImplementation(() => {})
  runOn('darwin')

  mocks.app = { isPackaged: true, exe: join(directory, 'Dogear.app/Contents/MacOS/Dogear') }
  mocks.events = new EventEmitter()
  mocks.quit = vi.fn()
  mocks.updaterReads = 0

  mocks.updater = Object.assign(new EventEmitter(), {
    checkForUpdates,
    downloadUpdate,
    quitAndInstall,
  })

  mocks.squirrel = Object.assign(new EventEmitter(), { checkForUpdates: validate })
})

afterEach(() => {
  vi.restoreAllMocks()
  chmodSync(directory, 0o700)
  rmSync(directory, { recursive: true, force: true })
})

// The updater picks its installer from the platform when it starts.
const runOn = (platform: NodeJS.Platform) =>
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)

function start() {
  const published: UpdateStatus[] = []

  const updater = createUpdater({
    clock: { now: () => new Date(now) },
    publish: (status) => published.push(status),
  })

  return { updater, published }
}

const failsWith = (error: Error) => async (): Promise<never> => {
  mocks.updater.emit('error', error)
  throw error
}

async function startReady() {
  const started = start()

  started.updater.check()
  mocks.updater.emit('update-available', found)
  started.updater.download()
  await vi.waitFor(() => expect(validate).toHaveBeenCalled())
  mocks.squirrel.emit('update-downloaded')
  expect(started.updater.status().state).toEqual({ kind: 'ready', release })

  return started
}

test('the automatic check runs at most once an hour, and a manual one at any time', () => {
  const { updater, published } = start()
  const upToDate = () => mocks.updater.emit('update-not-available')

  updater.checkIfDue()
  expect(checkForUpdates).toHaveBeenCalledTimes(1)
  upToDate()

  expect(published.at(-1)).toEqual({
    version: '0.1.0',
    state: { kind: 'idle', checkedAt: '2026-03-10T09:00:00.000Z' },
  })

  now += 30 * MINUTE
  updater.checkIfDue()
  expect(checkForUpdates).toHaveBeenCalledTimes(1)
  updater.check()
  expect(checkForUpdates).toHaveBeenCalledTimes(2)
  upToDate()

  now += 59 * MINUTE
  updater.checkIfDue()
  expect(checkForUpdates).toHaveBeenCalledTimes(2)
  now += MINUTE
  updater.checkIfDue()
  expect(checkForUpdates).toHaveBeenCalledTimes(3)
})

test('a manual check never overlaps a running one', () => {
  const { updater } = start()

  updater.checkIfDue()
  updater.check()
  updater.check()
  expect(checkForUpdates).toHaveBeenCalledTimes(1)
})

test('the automatic check leaves an update that is ready alone', async () => {
  const { updater } = await startReady()

  now += 24 * 60 * MINUTE
  updater.checkIfDue()
  expect(checkForUpdates).toHaveBeenCalledTimes(1)
  expect(updater.status().state).toEqual({ kind: 'ready', release })
})

test('a build that cannot update says why and never builds the platform updater', () => {
  const expectUnsupported = (reason: string): void => {
    const { updater, published } = start()

    updater.checkIfDue()
    updater.check()
    updater.download()
    updater.install()
    expect(updater.status()).toEqual({ version: '0.1.0', state: { kind: 'unsupported', reason } })
    expect(published).toEqual([])
    expect(mocks.updaterReads).toBe(0)
  }

  mocks.app.isPackaged = false
  expectUnsupported('development')

  mocks.app.isPackaged = true
  mocks.app.exe = '/private/var/AppTranslocation/x/d/Dogear.app/Contents/MacOS/Dogear'
  expectUnsupported('read-only-location')

  mocks.app.exe = '/missing/Dogear.app/Contents/MacOS/Dogear'
  expectUnsupported('read-only-location')
})

// Root can write everywhere, so this says nothing in a container that runs as root. On Windows
// `chmod` cannot make a folder read-only.
const canMakeReadOnly = process.platform !== 'win32' && process.getuid?.() !== 0

test.runIf(canMakeReadOnly)('a read-only Applications folder turns updates off', () => {
  chmodSync(directory, 0o500)

  expect(start().updater.status().state).toEqual({
    kind: 'unsupported',
    reason: 'read-only-location',
  })

  expect(mocks.updaterReads).toBe(0)
})

test('a supported build downloads only when asked and sends no installation id', () => {
  start()

  expect(mocks.updater).toMatchObject({
    autoDownload: false,
    autoInstallOnAppQuit: false,
    disableDifferentialDownload: true,
    requestHeaders: { 'x-user-staging-id': '' },
  })
})

test('an update is ready only after Squirrel validates it, and installs once on request', async () => {
  const { updater, published } = start()

  updater.check()
  mocks.updater.emit('update-available', found)
  expect(updater.status().state).toEqual({ kind: 'available', release })
  expect(downloadUpdate).not.toHaveBeenCalled()

  updater.download()
  updater.download()
  mocks.updater.emit('download-progress', { transferred: 42, total: 119 })

  expect(published.at(-1)?.state).toEqual({
    kind: 'downloading',
    release,
    received: 42,
    total: 119,
  })

  expect(validate).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(1))

  mocks.updater.emit('update-downloaded')
  updater.install()
  expect(updater.status().state).toMatchObject({ kind: 'downloading' })

  mocks.squirrel.emit('update-downloaded')
  expect(updater.status().state).toEqual({ kind: 'ready', release })
  expect(quitAndInstall).not.toHaveBeenCalled()

  updater.install()
  updater.install()
  expect(updater.status().state).toEqual({ kind: 'installing', release })
  expect(downloadUpdate).toHaveBeenCalledTimes(1)
  expect(quitAndInstall).toHaveBeenCalledTimes(1)
})

test('an update with a wrong signature never quits the app and can be downloaded again', async () => {
  const { updater } = start()

  updater.check()
  mocks.updater.emit('update-available', found)
  updater.download()
  await vi.waitFor(() => expect(validate).toHaveBeenCalled())
  mocks.updater.emit('error', new Error('Code signature at URL file:///x did not pass validation'))

  expect(updater.status().state).toEqual({
    kind: 'error',
    retry: 'download',
    message: "The update isn't signed by Dogear.",
    release,
  })

  updater.install()
  expect(quitAndInstall).not.toHaveBeenCalled()

  updater.download()
  expect(downloadUpdate).toHaveBeenCalledTimes(2)
})

test('a failed check or download is reported once and can run again', async () => {
  const { updater, published } = start()
  const offline = new Error('net::ERR_INTERNET_DISCONNECTED')
  const errors = () => published.filter(({ state }) => state.kind === 'error')

  checkForUpdates.mockImplementationOnce(failsWith(offline))
  updater.check()
  await vi.waitFor(() => expect(updater.status().state).toMatchObject({ retry: 'check' }))

  updater.check()
  mocks.updater.emit('update-available', found)
  downloadUpdate.mockImplementationOnce(failsWith(offline))
  updater.download()
  await vi.waitFor(() => expect(updater.status().state).toMatchObject({ retry: 'download' }))

  await new Promise((done) => setTimeout(done))
  expect(errors()).toHaveLength(2)
  expect(log).toHaveBeenCalledTimes(2)
  expect(validate).not.toHaveBeenCalled()
})

test('a feed with no published release counts as up to date', async () => {
  const { updater, published } = start()

  checkForUpdates.mockImplementationOnce(
    failsWith(
      Object.assign(new Error('Cannot find channel "latest-mac.yml"'), {
        code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND',
      }),
    ),
  )

  updater.check()

  await vi.waitFor(() =>
    expect(updater.status().state).toEqual({
      kind: 'idle',
      checkedAt: '2026-03-10T09:00:00.000Z',
    }),
  )

  await new Promise((done) => setTimeout(done))
  expect(published.map(({ state }) => state.kind)).toEqual(['checking', 'idle'])
  expect(log).not.toHaveBeenCalled()
})

test('an install that cannot start leaves an error the reader can retry', async () => {
  const { updater } = await startReady()

  quitAndInstall.mockImplementationOnce(() => {
    throw new Error('ShipIt could not start')
  })

  updater.install()

  expect(updater.status().state).toEqual({
    kind: 'error',
    retry: 'download',
    message: 'The update failed.',
    release,
  })

  updater.download()
  await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(2))
  mocks.squirrel.emit('update-downloaded')
  updater.install()
  expect(quitAndInstall).toHaveBeenCalledTimes(2)
})

// Windows

function runOnWindows({ certificate = publicKey }: { certificate?: string | null } = {}) {
  runOn('win32')
  Object.assign(process, { resourcesPath: directory })
  if (certificate) writeFileSync(join(directory, 'certificate.pem'), certificate)
}

test('on Windows any installed copy can update, and a quit installs the update', () => {
  runOnWindows()
  mocks.app.exe = '/missing/Dogear.exe'

  expect(start().updater.status().state).toEqual({ kind: 'idle', checkedAt: null })
  expect(mocks.updater).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: true })
})

test('on Windows a restart starts the installer only after the app has closed its data', async () => {
  runOnWindows()
  mocks.events.on('will-quit', () => expect(quitAndInstall).not.toHaveBeenCalled())

  const { updater } = start()

  updater.check()
  mocks.updater.emit('update-available', signedFeed)
  updater.download()
  expect(updater.status().state).toMatchObject({ kind: 'downloading' })
  mocks.updater.emit('update-downloaded')
  expect(updater.status().state).toEqual({ kind: 'ready', release })

  updater.install()
  updater.install()
  expect(updater.status().state).toEqual({ kind: 'installing', release })
  expect(mocks.quit).toHaveBeenCalledTimes(1)
  expect(quitAndInstall).not.toHaveBeenCalled()

  mocks.events.emit('will-quit')
  // Silent, and opens Dogear again.
  expect(quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true)
  expect(validate).not.toHaveBeenCalled()
})

test('on Windows a damaged download never installs and can be downloaded again', async () => {
  runOnWindows()
  const { updater } = start()

  updater.check()
  mocks.updater.emit('update-available', signedFeed)

  downloadUpdate.mockImplementationOnce(
    failsWith(new Error('sha512 checksum mismatch, expected a, got b')),
  )

  updater.download()

  await vi.waitFor(() =>
    expect(updater.status().state).toEqual({
      kind: 'error',
      retry: 'download',
      message: 'The download was damaged.',
      release,
    }),
  )

  updater.install()
  expect(mocks.quit).not.toHaveBeenCalled()

  updater.download()
  expect(downloadUpdate).toHaveBeenCalledTimes(2)
})

test.each([
  ['an update without a signature', feed, publicKey],
  ['any update when the build has no certificate', signedFeed, null],
])('on Windows %s is never downloaded', async (_, offered, certificate) => {
  runOnWindows({ certificate })
  const { updater } = start()

  updater.check()
  mocks.updater.emit('update-available', offered)
  updater.download()

  await vi.waitFor(() =>
    expect(updater.status().state).toEqual({
      kind: 'error',
      retry: 'download',
      message: "The update isn't signed by Dogear.",
      release,
    }),
  )

  updater.install()
  expect(downloadUpdate).not.toHaveBeenCalled()
  expect(mocks.quit).not.toHaveBeenCalled()
})

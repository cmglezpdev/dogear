import { accessSync, constants, existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { app, autoUpdater as squirrel } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import type { UpdateState, UpdateStatus } from '@shared/contracts'
import type { Clock } from './clock'
import { isFeedSigned } from './updateSignature'
import {
  noPublishedRelease,
  parseReleaseNotes,
  updateReducer,
  type UpdateEvent,
} from './updateState'

const CHECK_INTERVAL_MS = 60 * 60 * 1000

export interface Updater {
  status(): UpdateStatus
  check(): void
  checkIfDue(): void
  download(): void
  install(): void
}

// What each system checks about an update, and what installs it after electron-updater has
// downloaded it.
interface Installer {
  canReplaceApp(): boolean
  autoInstallOnAppQuit: boolean
  // Calls back when the update is checked, so that a quit installs it.
  onReady(listener: () => void): void
  // Throws when the feed is not Dogear's, before anything is downloaded.
  checkFeed(feed: UpdateInfo): void
  checkDownload(): void
  quitAndInstall(): void
}

const macOS: Installer = {
  // Squirrel replaces the bundle in place, so it needs to write to it and to the folder it is in.
  // macOS runs a quarantined app from a read-only copy under AppTranslocation.
  canReplaceApp() {
    const bundle = resolve(app.getPath('exe'), '../../..')

    if (bundle.includes('/AppTranslocation/')) return false

    try {
      accessSync(bundle, constants.W_OK)
      accessSync(dirname(bundle), constants.W_OK)
    } catch {
      return false
    }

    return true
  },

  // Off, so that electron-updater only fetches the zip and serves it on localhost. Squirrel then
  // downloads it from there and installs it on any quit.
  autoInstallOnAppQuit: false,

  // electron-updater's own `update-downloaded` fires before Squirrel has checked the signature.
  onReady: (listener) => squirrel.on('update-downloaded', listener),
  // Squirrel checks the signature of the app itself.
  checkFeed() {},
  checkDownload: () => squirrel.checkForUpdates(),

  // Electron closes the windows first, so a reader saves as on any close. `window-all-closed` then
  // quits the app, and `will-quit` closes the database before Squirrel replaces the bundle.
  quitAndInstall: () => autoUpdater.quitAndInstall(),
}

// Windows checks only certificates that it trusts, and Dogear's is self-signed. So the certificate
// signs the feed, and the app checks that with the certificate that it was built with.
// electron-updater then checks the installer against the SHA-512 in the feed.
const windows: Installer = {
  // The installer puts the app in the user's own folder.
  canReplaceApp: () => true,
  autoInstallOnAppQuit: true,
  onReady: (listener) => autoUpdater.on('update-downloaded', listener),

  checkFeed(feed) {
    const certificate = join(process.resourcesPath, 'certificate.pem')

    if (!existsSync(certificate) || !isFeedSigned(feed, readFileSync(certificate, 'utf8')))
      throw new Error('The update feed has no valid signature')
  },

  checkDownload() {},

  // `quitAndInstall` starts the installer before it quits, and the installer kills an app that is
  // still open. So the app quits first, and starts the installer once its database is closed.
  quitAndInstall() {
    app.once('will-quit', () => autoUpdater.quitAndInstall(true, true))
    app.quit()
  },
}

function initialState(installer: Installer): UpdateState {
  if (!app.isPackaged) return { kind: 'unsupported', reason: 'development' }
  if (!installer.canReplaceApp()) return { kind: 'unsupported', reason: 'read-only-location' }

  return { kind: 'idle', checkedAt: null }
}

export function createUpdater({
  clock,
  publish,
}: {
  clock: Clock
  publish: (status: UpdateStatus) => void
}): Updater {
  const installer = process.platform === 'win32' ? windows : macOS
  let state = initialState(installer)
  let lastCheck = -Infinity
  let feed: UpdateInfo

  const status = (): UpdateStatus => ({ version: app.getVersion(), state })

  const dispatch = (event: UpdateEvent): boolean => {
    const next = updateReducer(state, event)

    if (next === state) return false

    state = next
    publish(status())

    return true
  }

  // electron-updater emits a check or download error and also rejects with it.
  const failed = (error: unknown): void => {
    if (noPublishedRelease(error)) {
      dispatch({ type: 'notAvailable', checkedAt: clock.now().toISOString() })

      return
    }

    if (dispatch({ type: 'failed', error })) console.error('Update failed', error)
  }

  const check = (): void => {
    if (!dispatch({ type: 'check' })) return

    lastCheck = clock.now().getTime()
    void autoUpdater.checkForUpdates().catch(failed)
  }

  // Reading `autoUpdater` builds an updater for the platform, which a build that cannot update
  // must not do.
  if (state.kind !== 'unsupported') {
    autoUpdater.logger = null
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = installer.autoInstallOnAppQuit
    // The feed has no blockmaps, so a differential download would always fail first.
    autoUpdater.disableDifferentialDownload = true
    // electron-updater sends a random id of this installation with each check.
    autoUpdater.requestHeaders = { 'x-user-staging-id': '' }

    autoUpdater.on('update-available', (info) => {
      const { version, releaseNotes } = info

      feed = info

      dispatch({
        type: 'available',
        release: {
          version,
          notes: parseReleaseNotes(typeof releaseNotes === 'string' ? releaseNotes : ''),
        },
      })
    })

    autoUpdater.on('update-not-available', () =>
      dispatch({ type: 'notAvailable', checkedAt: clock.now().toISOString() }),
    )

    autoUpdater.on('download-progress', ({ transferred, total }) =>
      dispatch({ type: 'progress', received: transferred, total }),
    )

    // electron-updater repeats Squirrel's errors here, so Squirrel needs no listener of its own.
    autoUpdater.on('error', failed)

    installer.onReady(() => dispatch({ type: 'downloaded' }))
  }

  return {
    status,
    check,

    checkIfDue() {
      if (clock.now().getTime() - lastCheck >= CHECK_INTERVAL_MS) check()
    },

    download() {
      if (!dispatch({ type: 'download' })) return

      const run = async (): Promise<void> => {
        installer.checkFeed(feed)
        await autoUpdater.downloadUpdate()
        installer.checkDownload()
      }

      void run().catch(failed)
    },

    install() {
      if (!dispatch({ type: 'install' })) return

      try {
        installer.quitAndInstall()
      } catch (error) {
        failed(error)
      }
    },
  }
}

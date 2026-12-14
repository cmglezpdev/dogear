import { accessSync, constants } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { app, autoUpdater as squirrel } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateState, UpdateStatus } from '@shared/contracts'
import type { Clock } from './clock'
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

// Squirrel replaces the bundle in place, so it needs to write to it and to the folder it is in.
// macOS runs a quarantined app from a read-only copy under AppTranslocation.
function initialState(): UpdateState {
  if (!app.isPackaged) return { kind: 'unsupported', reason: 'development' }

  const bundle = resolve(app.getPath('exe'), '../../..')
  const unsupported: UpdateState = { kind: 'unsupported', reason: 'read-only-location' }

  if (bundle.includes('/AppTranslocation/')) return unsupported

  try {
    accessSync(bundle, constants.W_OK)
    accessSync(dirname(bundle), constants.W_OK)
  } catch {
    return unsupported
  }

  return { kind: 'idle', checkedAt: null }
}

export function createUpdater({
  clock,
  publish,
}: {
  clock: Clock
  publish: (status: UpdateStatus) => void
}): Updater {
  let state = initialState()
  let lastCheck = -Infinity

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
    autoUpdater.autoInstallOnAppQuit = false
    // The feed has no blockmaps, so a differential download would always fail first.
    autoUpdater.disableDifferentialDownload = true
    // electron-updater sends a random id of this installation with each check.
    autoUpdater.requestHeaders = { 'x-user-staging-id': '' }

    autoUpdater.on('update-available', ({ version, releaseNotes }) =>
      dispatch({
        type: 'available',
        release: {
          version,
          notes: parseReleaseNotes(typeof releaseNotes === 'string' ? releaseNotes : ''),
        },
      }),
    )

    autoUpdater.on('update-not-available', () =>
      dispatch({ type: 'notAvailable', checkedAt: clock.now().toISOString() }),
    )

    autoUpdater.on('download-progress', ({ transferred, total }) =>
      dispatch({ type: 'progress', received: transferred, total }),
    )

    // electron-updater repeats Squirrel's errors here, so Squirrel needs no listener of its own.
    autoUpdater.on('error', failed)

    // electron-updater's own `update-downloaded` fires before Squirrel has checked the signature.
    squirrel.on('update-downloaded', () => dispatch({ type: 'downloaded' }))
  }

  return {
    status,
    check,

    checkIfDue() {
      if (clock.now().getTime() - lastCheck >= CHECK_INTERVAL_MS) check()
    },

    download() {
      if (!dispatch({ type: 'download' })) return

      // With autoInstallOnAppQuit off, electron-updater only fetches the zip and serves it on
      // localhost.
      void autoUpdater
        .downloadUpdate()
        .then(() => squirrel.checkForUpdates())
        .catch(failed)
    },

    // Electron closes the windows first, so a reader saves as on any close. `window-all-closed` then
    // quits the app, and `will-quit` closes the database before Squirrel replaces the bundle.
    install() {
      if (!dispatch({ type: 'install' })) return

      try {
        autoUpdater.quitAndInstall()
      } catch (error) {
        failed(error)
      }
    },
  }
}

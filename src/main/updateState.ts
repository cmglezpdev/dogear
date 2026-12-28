import type { Release, UpdateState } from '@shared/contracts'

export type UpdateEvent =
  | { type: 'check' }
  | { type: 'notAvailable'; checkedAt: string }
  | { type: 'available'; release: Release }
  | { type: 'download' }
  | { type: 'progress'; received: number; total: number }
  | { type: 'downloaded' }
  | { type: 'install' }
  | { type: 'failed'; error: unknown }

export function updateReducer(state: UpdateState, event: UpdateEvent): UpdateState {
  switch (event.type) {
    case 'check':
      return state.kind === 'idle' || (state.kind === 'error' && state.retry === 'check')
        ? { kind: 'checking' }
        : state

    case 'notAvailable':
      return state.kind === 'checking' ? { kind: 'idle', checkedAt: event.checkedAt } : state

    case 'available':
      return state.kind === 'checking' ? { kind: 'available', release: event.release } : state

    case 'download':
      return state.kind === 'available' || (state.kind === 'error' && state.retry === 'download')
        ? { kind: 'downloading', release: state.release, received: 0, total: 0 }
        : state

    case 'progress':
      return state.kind === 'downloading'
        ? { ...state, received: event.received, total: event.total }
        : state

    case 'downloaded':
      return state.kind === 'downloading' ? { kind: 'ready', release: state.release } : state

    case 'install':
      return state.kind === 'ready' ? { kind: 'installing', release: state.release } : state

    case 'failed': {
      const message = updateErrorMessage(event.error)

      if (state.kind === 'checking') return { kind: 'error', retry: 'check', message }

      if (state.kind === 'downloading' || state.kind === 'installing')
        // The feed URL holds only the newest release, so a 404 means a newer one replaced this.
        return httpStatus(event.error) === 404
          ? { kind: 'error', retry: 'check', message }
          : { kind: 'error', retry: 'download', message, release: state.release }

      return state
    }
  }
}

export function parseReleaseNotes(text: string): Release['notes'] {
  const notes: Release['notes'] = []

  for (const line of text.split(/\r?\n/))
    if (line.startsWith('### ')) notes.push({ title: line.slice(4).trim(), items: [] })
    else if (line.startsWith('* ')) notes.at(-1)?.items.push(line.slice(2).trim())

  return notes
}

export const noPublishedRelease = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND'

// electron-updater puts the status on the error of a feed request, and only in the text of a
// download error.
function httpStatus(error: unknown): number | null {
  if (!(error instanceof Error)) return null
  if ('statusCode' in error && typeof error.statusCode === 'number') return error.statusCode

  const status = /^Cannot download .*, status (\d{3})/.exec(error.message)?.[1]

  return status ? Number(status) : null
}

export function updateErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const status = httpStatus(error)

  if (/appears to be a downgrade/.test(message))
    return 'The update is older than the version you have.'
  if (/code requirement|did not pass validation|no valid signature/i.test(message))
    return "The update isn't signed by Dogear."
  if (/ENOSPC|no space left/i.test(message)) return "There isn't enough free disk space."
  if (/checksum mismatch|^ditto: /i.test(message)) return 'The download was damaged.'
  if (/net::ERR_|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT/.test(message))
    return "Couldn't reach the update server."
  if (status) return `The update server answered ${status}.`

  // Any other text can hold a file path, which the renderer must not receive. Main logs the error.
  return 'The update failed.'
}

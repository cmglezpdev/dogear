import { expect, test } from 'vitest'
import { UpdateStateSchema, type UpdateState } from '@shared/contracts'
import {
  noPublishedRelease,
  parseReleaseNotes,
  updateErrorMessage,
  updateReducer as next,
  type UpdateEvent,
} from '@main/updateState'

const release = { version: '0.2.0', notes: [{ title: 'Features', items: ['Updates'] }] }
const checkedAt = '2026-03-10T09:00:00.000Z'
const offline = new Error('net::ERR_INTERNET_DISCONNECTED')

const run = (state: UpdateState, ...events: UpdateEvent[]): UpdateState =>
  events.reduce(next, state)

const idle: UpdateState = { kind: 'idle', checkedAt: null }
const available: UpdateState = { kind: 'available', release }
const downloading = run(available, { type: 'download' })
const ready: UpdateState = { kind: 'ready', release }

test('a check finds nothing, a release or an error that a new check clears', () => {
  const checking = run(idle, { type: 'check' })

  expect(checking).toEqual({ kind: 'checking' })
  expect(run(checking, { type: 'notAvailable', checkedAt })).toEqual({ kind: 'idle', checkedAt })
  expect(run(checking, { type: 'available', release })).toEqual(available)

  const failed = run(checking, { type: 'failed', error: offline })

  expect(failed).toEqual({
    kind: 'error',
    retry: 'check',
    message: "Couldn't reach the update server.",
  })

  expect(run(failed, { type: 'check' })).toEqual(checking)
})

test('a download reports progress, then waits for the reader to restart', () => {
  expect(downloading).toEqual({ kind: 'downloading', release, received: 0, total: 0 })

  const half = run(downloading, { type: 'progress', received: 5, total: 10 })

  expect(half).toEqual({ kind: 'downloading', release, received: 5, total: 10 })
  expect(run(half, { type: 'downloaded' })).toEqual(ready)
  expect(run(ready, { type: 'install' })).toEqual({ kind: 'installing', release })
})

test('a failed download or install keeps the release and downloads again', () => {
  for (const state of [downloading, run(ready, { type: 'install' })]) {
    const failed = run(state, { type: 'failed', error: offline })

    expect(failed).toMatchObject({ kind: 'error', retry: 'download', release })
    expect(UpdateStateSchema.parse(failed)).toEqual(failed)
    expect(run(failed, { type: 'download' })).toEqual(downloading)
  }
})

test('a release that is gone from the server sends the reader back to a check', () => {
  const gone = new Error('Cannot download "https://github.com/x.zip", status 404: Not Found')

  expect(run(downloading, { type: 'failed', error: gone })).toEqual({
    kind: 'error',
    retry: 'check',
    message: 'The update server answered 404.',
  })
})

test('an event that does not fit the state changes nothing', () => {
  const ignored: [UpdateState, UpdateEvent[]][] = [
    [idle, [{ type: 'download' }, { type: 'install' }, { type: 'failed', error: offline }]],
    [{ kind: 'checking' }, [{ type: 'check' }, { type: 'download' }]],
    [available, [{ type: 'check' }, { type: 'install' }, { type: 'downloaded' }]],
    [downloading, [{ type: 'check' }, { type: 'download' }, { type: 'install' }]],
    [ready, [{ type: 'check' }, { type: 'download' }, { type: 'failed', error: offline }]],
    [{ kind: 'installing', release }, [{ type: 'install' }, { type: 'check' }]],
    [
      { kind: 'error', retry: 'download', message: 'x', release },
      [{ type: 'check' }, { type: 'downloaded' }, { type: 'failed', error: offline }],
    ],
    [
      { kind: 'unsupported', reason: 'development' },
      [{ type: 'check' }, { type: 'download' }, { type: 'install' }],
    ],
  ]

  for (const [state, events] of ignored)
    for (const event of events) expect(next(state, event), event.type).toBe(state)
})

test('release notes become plain sections, with no markup interpreted', () => {
  expect(
    parseReleaseNotes(
      'ignored\r\n* orphan\r\n### Features\r\n\r\n* Updates\r\n* <b>plain text</b>\r\n### Fixes\r\n* Restart\r\n',
    ),
  ).toEqual([
    { title: 'Features', items: ['Updates', '<b>plain text</b>'] },
    { title: 'Fixes', items: ['Restart'] },
  ])

  expect(parseReleaseNotes('')).toEqual([])
})

test.each([
  [
    Object.assign(new Error('503 Service Unavailable\nHeaders: { "set-cookie": "secret" }'), {
      statusCode: 503,
    }),
    'The update server answered 503.',
  ],
  [
    new Error('Cannot download "https://github.com/x.zip", status 500: Internal Server Error'),
    'The update server answered 500.',
  ],
  [offline, "Couldn't reach the update server."],
  [
    new Error(
      'Code signature at URL file:///x/Dogear.app/ did not pass validation: code failed to satisfy specified code requirement(s)',
    ),
    "The update isn't signed by Dogear.",
  ],
  [
    new Error(
      "Cannot update to a bundle with a lower version number. The application has ElectronSquirrelPreventDowngrades enabled and is trying to update from '0.2.0' to '0.1.0' which appears to be a downgrade",
    ),
    'The update is older than the version you have.',
  ],
  [new Error('The update feed has no valid signature'), "The update isn't signed by Dogear."],
  [new Error('sha512 checksum mismatch, expected a, got b'), 'The download was damaged.'],
  [new Error("ditto: Couldn't read PKZip signature"), 'The download was damaged.'],
  [new Error('ENOSPC: no space left on device, write'), "There isn't enough free disk space."],
  [
    new Error('ditto: /x/Dogear.app: No space left on device'),
    "There isn't enough free disk space.",
  ],
  [
    new Error(
      "ENOTDIR: not a directory, mkdir '/Users/reader/Library/Caches/dogear-updater/pending'",
    ),
    'The update failed.',
  ],
])('%s becomes one short line', (error, line) => {
  expect(updateErrorMessage(error)).toBe(line)
})

test('only a missing channel file means that no release is published', () => {
  const missing = Object.assign(new Error('404'), { code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' })

  expect(noPublishedRelease(missing)).toBe(true)
  expect(noPublishedRelease(new Error('404'))).toBe(false)
  expect(noPublishedRelease(null)).toBe(false)
})

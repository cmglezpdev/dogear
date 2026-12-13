import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UpdateState, UpdateStatus } from '@shared/contracts'
import { collectErrors, launch } from './helpers'

const release = {
  version: '0.2.0',
  notes: [
    {
      title: 'Features',
      items: ['download and install new versions from the app', '<b>plain text</b>'],
    },
    { title: 'Bug Fixes', items: Array.from({ length: 12 }, (_, index) => `fix ${index + 1}`) },
  ],
}

async function withApp(
  run: (app: ElectronApplication, page: Page, errors: string[]) => Promise<void>,
): Promise<void> {
  const data = await mkdtemp(join(tmpdir(), 'dogear-updates-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()
    await run(app, page, errors)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
}

function push(app: ElectronApplication, state: UpdateState): Promise<void> {
  const status: UpdateStatus = { version: '0.1.0', state }

  return app.evaluate(({ BrowserWindow }, next) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('updates:status', next)
  }, status)
}

const openSettings = (page: Page) =>
  page.getByRole('button', { name: 'Settings', exact: true }).click()

const updates = (page: Page) => page.getByRole('region', { name: 'Updates', exact: true })

test('a development build says why updates are off', () => {
  test.skip(Boolean(process.env.DOGEAR_E2E_APP), 'A packaged app can update.')

  return withApp(async (_app, page) => {
    await openSettings(page)

    const section = updates(page)

    await expect(section.getByText(/^Dogear \d+\.\d+\.\d+$/)).toBeVisible()

    await expect(section.getByRole('status')).toHaveText('Updates are off in a development build.')
    await expect(section.getByRole('button', { name: 'Check for updates' })).toBeDisabled()
  })
})

test('Settings shows each step of an update with its one action', () =>
  withApp(async (app, page) => {
    await openSettings(page)

    const section = updates(page)
    const status = section.getByRole('status')
    const notes = section.getByRole('region', { name: 'Release notes' })
    const progress = section.getByRole('progressbar', { name: 'Update download' })

    const expectStep = async (state: UpdateState, text: string | RegExp, action: string) => {
      await push(app, state)
      await expect(status).toHaveText(text)
      await expect(section.getByRole('button')).toHaveText([action])
    }

    const action = section.getByRole('button')

    await expectStep(
      { kind: 'unsupported', reason: 'read-only-location' },
      /^Move Dogear to an Applications folder you can write to/,
      'Check for updates',
    )

    await expect(action).toBeDisabled()

    await expectStep(
      { kind: 'idle', checkedAt: null },
      'Not checked for updates yet.',
      'Check for updates',
    )

    await expect(action).toBeEnabled()

    await expectStep(
      { kind: 'idle', checkedAt: new Date(2026, 2, 10, 9, 5).toISOString() },
      /^Dogear is up to date\. Last checked Mar 10, 2026, 9:05\sAM\.$/,
      'Check for updates',
    )

    await expectStep({ kind: 'checking' }, 'Checking for updates…', 'Check for updates')
    await expect(action).toBeDisabled()

    await expectStep(
      { kind: 'available', release },
      'Dogear 0.2.0 is available.',
      'Download update',
    )

    await expect(action).toBeEnabled()
    await expect(notes.getByText('<b>plain text</b>')).toBeVisible()
    expect((await notes.boundingBox())?.height).toBeLessThanOrEqual(192)
    await notes.getByText('fix 12').scrollIntoViewIfNeeded()
    await expect(notes.getByText('fix 12')).toBeInViewport()
    await notes.getByText('Features').scrollIntoViewIfNeeded()
    await section.scrollIntoViewIfNeeded()
    await page.screenshot({ path: 'tests/e2e/screenshots/settings-update.png' })

    await expectStep(
      { kind: 'downloading', release, received: 42_000_000, total: 119_000_000 },
      'Downloading Dogear 0.2.0…',
      'Download update',
    )

    await expect(action).toBeDisabled()
    await expect(notes).toHaveCount(0)
    await expect(progress).toBeVisible()
    await expect(section.getByText('42 of 119 MB')).toBeVisible()

    await expectStep({ kind: 'ready', release }, /^Dogear 0\.2\.0 is ready\./, 'Restart to update')
    await expect(progress).toHaveCount(0)
    await expect(action).toBeEnabled()

    await expectStep(
      { kind: 'installing', release },
      'Installing Dogear 0.2.0…',
      'Restart to update',
    )

    await expect(action).toBeDisabled()

    await expectStep(
      {
        kind: 'error',
        retry: 'download',
        message: "The update isn't signed by Dogear.",
        release,
      },
      "The update isn't signed by Dogear.",
      'Try again',
    )

    await expect(action).toBeEnabled()
  }))

test('the library offers an update that waits for the reader, and its button opens Settings', () =>
  withApp(async (app, page) => {
    const topbar = page.locator('.topbar-actions').getByRole('button')
    const without = ['Statistics', 'Import', '', '']

    await expect(topbar).toHaveText(without)

    const steps: [UpdateState, string | null][] = [
      [{ kind: 'available', release }, 'Update available'],
      [{ kind: 'checking' }, null],
      [{ kind: 'downloading', release, received: 0, total: 0 }, 'Downloading update'],
      [{ kind: 'error', retry: 'download', message: 'Offline', release }, null],
      [{ kind: 'ready', release }, 'Update ready'],
      [{ kind: 'idle', checkedAt: null }, null],
      [{ kind: 'available', release }, 'Update available'],
    ]

    for (const [state, label] of steps) {
      await push(app, state)
      await expect(topbar).toHaveText(label ? ['Statistics', 'Import', label, '', ''] : without)
    }

    await page.screenshot({ path: 'tests/e2e/screenshots/library-update.png' })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 560))
    await page.getByRole('button', { name: 'Update available' }).click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(updates(page).getByRole('button')).toBeInViewport({ ratio: 1 })
  }))

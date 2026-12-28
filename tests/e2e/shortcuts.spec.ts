import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  bookCard,
  launch,
  importThroughDialog,
  clickText,
  collectErrors,
  minutesAndSeconds,
  queryDb,
  selectWithMouse,
} from './helpers'

const NOW = '2026-03-10T09:00:00'

const sessions = (data: string) =>
  queryDb<{ day: string; seconds: number; mode: string; target_seconds: number | null }>(
    data,
    'SELECT day, seconds, mode, target_seconds FROM reading_sessions',
  )

function storedShortcuts(data: string): unknown {
  const [row] = queryDb<{ value: string }>(data, 'SELECT value FROM settings')

  return row ? JSON.parse(row.value).timerShortcuts : null
}

const expectTimer = (page: Page, status: 'idle' | 'running' | 'paused' | 'finished') =>
  expect(page.locator('.reading-timer')).toHaveAttribute('data-status', status)

const expectClockPast = (page: Page, seconds: number) =>
  expect
    .poll(async () => {
      const text = await page.getByRole('timer', { name: 'Reading time' }).textContent()
      const [minutes, rest] = (text ?? '').split(':').map(Number)

      return minutes * 60 + rest
    })
    .toBeGreaterThan(seconds)

async function openPdf(page: Page): Promise<void> {
  await bookCard(page, 'Un paseo entre páginas').click()
  await expect(page.locator('[data-current-page="1"]')).toBeVisible()
}

const openSettings = (page: Page) =>
  page.getByRole('button', { name: 'Settings', exact: true }).click()

const keyText = (mac: string, other: string): string =>
  process.platform === 'darwin' ? mac : other

const changeButton = (page: Page, action: string, shortcut: string) =>
  page.getByRole('button', { name: `Change shortcut for ${action}, ${shortcut}`, exact: true })

async function withApp(
  run: (app: ElectronApplication, data: string, relaunch: () => Promise<Page>) => Promise<void>,
): Promise<void> {
  const data = await mkdtemp(join(tmpdir(), 'dogear-shortcuts-'))
  let app = await launch(data, NOW)

  try {
    await run(app, data, async () => {
      await app.close()
      app = await launch(data, NOW)

      return app.firstWindow()
    })
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
}

test('the default keys start, pause, resume and complete the timer on a PDF', () =>
  withApp(async (app, data) => {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await openPdf(page)

    await page.keyboard.press('Alt+p')
    await page.keyboard.press('Alt+c')
    await expectTimer(page, 'idle')

    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'running')
    await expectClockPast(page, 0)

    await page.keyboard.press('Alt+p')
    await expectTimer(page, 'paused')
    await expect.poll(() => sessions(data)).toHaveLength(1)

    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'running')
    await expectClockPast(page, 1)

    await page.getByRole('timer', { name: 'Reading time' }).hover()
    await page.getByRole('button', { name: 'Pause' }).hover()
    await expect(page.getByRole('tooltip')).toHaveText(`Pause ${keyText('⌥P', 'Alt+P')}`)

    const stop = await page.getByRole('button', { name: 'Stop' }).boundingBox()

    if (!stop) throw new Error('The Stop button must be visible.')

    // In one jump the pointer would land in the area where Radix keeps the first tooltip open.
    await page.mouse.move(stop.x + stop.width / 2, stop.y + stop.height / 2, { steps: 10 })

    await expect(
      page.getByRole('tooltip', { name: `Stop and save ${keyText('⌥C', 'Alt+C')}` }),
    ).toBeVisible()

    await page.keyboard.press('Alt+c')
    await expectTimer(page, 'idle')

    await expect
      .poll(() => sessions(data))
      .toEqual([
        { day: '2026-03-10', seconds: expect.any(Number), mode: 'stopwatch', target_seconds: null },
      ])

    const { seconds } = sessions(data)[0]

    expect(seconds).toBeGreaterThanOrEqual(2)

    await expect(
      page.getByText(`Saved ${minutesAndSeconds(seconds)} of reading time`),
    ).toBeVisible()

    await page.screenshot({ path: 'tests/e2e/screenshots/reader-timer-saved.png' })

    // The renderer's clock stands still, so a slow machine cannot turn this into a full second.
    await page.clock.setFixedTime(new Date())
    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'running')
    await page.keyboard.press('Alt+c')

    await expect(
      page.getByText('Nothing saved. The timer ran for less than a second.'),
    ).toBeVisible()

    expect(sessions(data)).toHaveLength(1)
    expect(errors).toEqual([])
  }))

test('Start uses the countdown the popover holds, and opens the popover when it has no duration', () =>
  withApp(async (app) => {
    const page = await app.firstWindow()

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await openPdf(page)

    const minutes = page.getByRole('textbox', { name: 'Countdown minutes' })

    await page.getByRole('button', { name: 'Timer' }).click()
    await page.getByRole('radio', { name: 'Countdown' }).click()
    await page.getByRole('radio', { name: 'Custom' }).click()
    await page.keyboard.press('Escape')
    await expect(minutes).toBeHidden()

    await page.keyboard.press('Alt+s')
    await expect(minutes).toBeVisible()
    await expectTimer(page, 'idle')

    await minutes.fill('0.05')
    await page.keyboard.press('Escape')
    await expect(minutes).toBeHidden()
    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'finished')

    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'running')
    await page.keyboard.press('Alt+c')
    await expectTimer(page, 'idle')
  }))

test('the keys work with the focus inside EPUB text, and arrows still turn one page', () =>
  withApp(async (app, data) => {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/garden.epub'))
    await bookCard(page, 'El jardín de las palabras').click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

    const content = page.locator('.epub-content')
    const first = (await content.getAttribute('data-cfi')) ?? ''

    await page.getByRole('button', { name: 'Next' }).click()
    await expect(content).not.toHaveAttribute('data-cfi', first)
    const second = (await content.getAttribute('data-cfi')) ?? ''

    await page.getByRole('button', { name: 'Previous' }).click()
    await expect(content).toHaveAttribute('data-cfi', first)

    // Foliate can replace a section frame while it paginates, so retry until a frame has the focus.
    await expect
      .poll(async () => {
        for (const frame of page.frames().filter((item) => item.url().startsWith('blob:')))
          try {
            await clickText(page, frame.getByRole('heading', { name: 'El umbral', exact: true }))
            if (await frame.evaluate(() => document.hasFocus())) return true
          } catch {
            /* This frame is gone. */
          }

        return false
      })
      .toBe(true)

    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'running')
    await expectClockPast(page, 0)
    await page.keyboard.press('Alt+p')
    await expectTimer(page, 'paused')
    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'running')
    await page.keyboard.press('Alt+c')
    await expectTimer(page, 'idle')
    await expect.poll(() => sessions(data)).toMatchObject([{ mode: 'stopwatch' }])
    await expect(page.getByText(/^Saved .* of reading time$/)).toBeVisible()
    // The message must not cover the page buttons.
    await page.getByRole('button', { name: 'Next' }).click({ trial: true, timeout: 1000 })

    await page.keyboard.press('ArrowRight')
    await expect(content).toHaveAttribute('data-cfi', second)
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()
    await expect(content).toHaveAttribute('data-cfi', second)
    expect(errors).toEqual([])
  }))

test('the keys do nothing while the reader types a comment', () =>
  withApp(async (app) => {
    const page = await app.firstWindow()

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await openPdf(page)
    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'running')

    await selectWithMouse(
      page,
      page
        .locator('[data-page="1"] .textLayer')
        .getByText('Pagina 1: El jardin de las palabras', { exact: true }),
    )

    await page.getByRole('button', { name: 'Add comment', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Comment', exact: true })).toBeFocused()

    await page.keyboard.press('Alt+p')
    await page.keyboard.press('Alt+c')
    await expectTimer(page, 'running')

    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toHaveCount(0)
    await page.keyboard.press('Alt+p')
    await expectTimer(page, 'paused')
  }))

test('the library top bar ends with Statistics, Import, Settings and Appearance', () =>
  withApp(async (app) => {
    const page = await app.firstWindow()

    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()

    const names = await page
      .locator('.topbar-actions')
      .getByRole('button')
      .evaluateAll((buttons) =>
        buttons
          .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
          .map((button) => button.getAttribute('aria-label') ?? button.textContent?.trim()),
      )

    expect(names).toEqual(['Statistics', 'Import', 'Settings', 'Appearance'])
  }))

test('a shortcut changed in Settings replaces the old one and survives a relaunch', () =>
  withApp(async (app, data, relaunch) => {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await openSettings(page)
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()

    const reset = page.getByRole('button', { name: 'Reset to defaults' })

    await expect(reset).toBeDisabled()

    const start = changeButton(page, 'Start', keyText('⌥S', 'Alt+S'))
    const waiting = page.getByText('Press keys…')

    await start.click()
    await expect(waiting).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(start).toBeFocused()
    await start.press('Space')
    await expect(waiting).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(waiting).toHaveCount(0)
    expect(storedShortcuts(data)).toBeNull()

    await start.press('Enter')
    await page.keyboard.press('Control+Shift+g')
    await expect(changeButton(page, 'Start', keyText('⌃⇧G', 'Ctrl+Shift+G'))).toBeVisible()

    await expect
      .poll(() => storedShortcuts(data))
      .toEqual({ start: 'Ctrl+Shift+G', pause: 'Alt+P', complete: 'Alt+C', discard: null })

    await expect(reset).toHaveCSS('opacity', '1')
    await page.screenshot({ path: 'tests/e2e/screenshots/settings.png' })
    expect(errors).toEqual([])

    page = await relaunch()
    await openPdf(page)
    await page.keyboard.press('Alt+s')
    await expectTimer(page, 'idle')
    await page.keyboard.press('Control+Shift+g')
    await expectTimer(page, 'running')

    await page.getByRole('button', { name: 'Library' }).click()
    await openSettings(page)
    await page.getByRole('button', { name: 'Reset to defaults' }).click()
    await expect(changeButton(page, 'Start', keyText('⌥S', 'Alt+S'))).toBeVisible()

    await expect
      .poll(() => storedShortcuts(data))
      .toEqual({ start: 'Alt+S', pause: 'Alt+P', complete: 'Alt+C', discard: null })
  }))

test('a reserved, a taken and an unsupported key are refused with the reason', () =>
  withApp(async (app, data) => {
    const page = await app.firstWindow()
    const alert = page.getByRole('alert')

    await openSettings(page)
    await changeButton(page, 'Complete', keyText('⌥C', 'Alt+C')).click()

    await page.keyboard.press('Meta+w')
    await expect(alert).toHaveText('Dogear or the system already uses this shortcut.')
    await page.keyboard.press('Alt+s')
    await expect(alert).toHaveText('Start and Complete cannot share a shortcut.')
    await page.keyboard.press('ArrowUp')
    await expect(alert).toHaveText('Use a letter, a digit or a function key.')
    await expect(page.getByText('Press keys…')).toBeVisible()
    expect(storedShortcuts(data)).toBeNull()

    // Alt+F4 closes the window everywhere but on macOS.
    if (process.platform !== 'darwin') {
      await page.keyboard.press('Alt+F4')
      await expect(alert).toHaveText('Dogear or the system already uses this shortcut.')
      expect(storedShortcuts(data)).toBeNull()
    }

    await page.keyboard.press('F6')
    await expect(changeButton(page, 'Complete', 'F6')).toBeVisible()
    await expect(alert).toHaveCount(0)
    await expect.poll(() => storedShortcuts(data)).toMatchObject({ complete: 'F6' })
  }))

test('one key shared by Start and Pause toggles the timer', () =>
  withApp(async (app, data) => {
    const page = await app.firstWindow()

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await openSettings(page)
    await changeButton(page, 'Pause', keyText('⌥P', 'Alt+P')).click()
    await page.keyboard.press('Alt+s')
    await expect.poll(() => storedShortcuts(data)).toMatchObject({ start: 'Alt+S', pause: 'Alt+S' })

    await page.getByRole('button', { name: 'Library' }).click()
    await openPdf(page)

    for (const status of ['running', 'paused', 'running'] as const) {
      await page.keyboard.press('Alt+s')
      await expectTimer(page, status)
    }
  }))

test('Discard has no shortcut until the reader sets one, and the reader can remove it', () =>
  withApp(async (app, data) => {
    const page = await app.firstWindow()
    const alert = page.getByRole('alert')
    const remove = page.getByRole('button', { name: 'Remove shortcut for Discard' })

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await openPdf(page)
    await page.keyboard.press('Alt+s')
    await expectClockPast(page, 0)

    // Keys that no shortcut can use must not count as the unset one.
    for (const key of ['ArrowUp', 'Escape', 'Shift', ';']) await page.keyboard.press(key)

    await expectTimer(page, 'running')
    await page.keyboard.press('Alt+c')
    await expect.poll(() => sessions(data)).toHaveLength(1)

    await page.getByRole('button', { name: 'Library' }).click()
    await openSettings(page)
    await expect(remove).toHaveCount(0)
    await changeButton(page, 'Discard', 'not set').click()
    await page.keyboard.press('Alt+c')
    await expect(alert).toHaveText('Complete and Discard cannot share a shortcut.')
    await page.keyboard.press('Alt+x')
    await expect(changeButton(page, 'Discard', keyText('⌥X', 'Alt+X'))).toBeVisible()
    await expect.poll(() => storedShortcuts(data)).toMatchObject({ discard: 'Alt+X' })

    await page.getByRole('button', { name: 'Library' }).click()
    await openPdf(page)
    await page.keyboard.press('Alt+s')
    await expectClockPast(page, 0)
    await page.keyboard.press('Alt+p')
    await expect.poll(() => sessions(data)).toHaveLength(2)
    await page.keyboard.press('Alt+x')
    await expect(page.getByText('Reading time discarded')).toBeVisible()
    await expectTimer(page, 'idle')
    expect(sessions(data)).toHaveLength(1)

    await page.getByRole('button', { name: 'Library' }).click()
    await openSettings(page)
    await remove.click()
    await expect(changeButton(page, 'Discard', 'not set')).toBeVisible()
    await expect(remove).toHaveCount(0)
    await expect.poll(() => storedShortcuts(data)).toMatchObject({ discard: null })
  }))

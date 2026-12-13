import { test, expect, type Page } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  launch,
  importThroughDialog,
  collectErrors,
  elementRgb,
  minutesAndSeconds,
  queryDb,
  rgbDistance,
} from './helpers'

const NOW = '2026-03-10T09:00:00'

interface Row {
  id: string
  day: string
  seconds: number
  mode: string
  target_seconds: number | null
}

const sessions = (data: string): Row[] =>
  queryDb<Row & Record<string, unknown>>(
    data,
    'SELECT id, day, seconds, mode, target_seconds FROM reading_sessions ORDER BY started_at, id',
  )

const clock = (page: Page) => page.getByRole('timer', { name: 'Reading time' })

async function shown(page: Page): Promise<number> {
  const [minutes, seconds] = ((await clock(page).textContent()) ?? '').split(':').map(Number)

  return minutes * 60 + seconds
}

async function startStopwatch(page: Page, seconds: number): Promise<void> {
  await page.getByRole('button', { name: 'Timer' }).click()
  await page.getByRole('radio', { name: 'Stopwatch' }).click()
  await page.getByRole('button', { name: 'Start' }).click()
  await expect.poll(() => shown(page)).toBeGreaterThanOrEqual(seconds)
}

async function pressInPill(page: Page, name: 'Pause' | 'Stop' | 'Discard'): Promise<void> {
  await clock(page).hover()
  await page.getByRole('button', { name, exact: true }).click()
}

async function openPdf(
  data: string,
): Promise<{ app: Awaited<ReturnType<typeof launch>>; page: Page; errors: string[] }> {
  const app = await launch(data, NOW)
  const page = await app.firstWindow()
  const errors = collectErrors(page)

  await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
  await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
  await expect(page.locator('[data-current-page="1"]')).toBeVisible()

  return { app, page, errors }
}

test('the stopwatch counts up, saves on a heartbeat, pauses, resumes and stops', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-'))
  const { app, page, errors } = await openPdf(data)

  try {
    await page.getByRole('button', { name: 'Timer' }).click()
    await page.getByRole('button', { name: 'Start' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'running')
    await expect.poll(() => shown(page)).toBeGreaterThanOrEqual(2)
    expect(sessions(data)).toEqual([])
    // Nobody paused or stopped: only the 15 second heartbeat can have saved this row.
    await expect.poll(() => sessions(data), { timeout: 25_000 }).toHaveLength(1)
    const [heartbeat] = sessions(data)

    expect(heartbeat).toMatchObject({ day: '2026-03-10', mode: 'stopwatch', target_seconds: null })
    expect(heartbeat.seconds).toBeGreaterThanOrEqual(14)
    expect(heartbeat.seconds).toBeLessThanOrEqual(30)
    await clock(page).hover()
    await page.getByRole('button', { name: 'Pause' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'paused')
    const paused = await shown(page)

    expect(paused).toBeGreaterThanOrEqual(heartbeat.seconds)
    await expect.poll(() => sessions(data)[0].seconds).toBe(paused)
    // Showing that a paused timer stands still takes real time to pass.
    await page.waitForTimeout(1500)
    expect(await shown(page)).toBe(paused)
    expect(sessions(data)[0].seconds).toBe(paused)
    await clock(page).hover()
    await page.getByRole('button', { name: 'Resume' }).click()
    await expect.poll(() => shown(page)).toBeGreaterThan(paused)
    await clock(page).hover()
    await page.getByRole('button', { name: 'Pause' }).click()
    const second = await shown(page)

    await expect.poll(() => sessions(data)[0].seconds).toBe(second)
    expect(sessions(data)).toHaveLength(1)
    await clock(page).hover()
    await page.getByRole('button', { name: 'Stop' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'idle')
    expect(sessions(data)).toEqual([{ ...heartbeat, seconds: second }])
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('leaving the reader while the timer runs saves the session', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-leave-'))
  const { app, page, errors } = await openPdf(data)

  try {
    await page.getByRole('button', { name: 'Timer' }).click()
    await page.getByRole('button', { name: 'Start' }).click()
    await expect.poll(() => shown(page)).toBeGreaterThanOrEqual(2)
    await page.getByRole('button', { name: 'Library' }).click()
    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()
    await expect.poll(() => sessions(data).length).toBe(1)
    expect(sessions(data)[0].seconds).toBeGreaterThanOrEqual(2)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('a short countdown ends by itself with a calm message and can continue as a stopwatch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-countdown-'))
  const { app, page, errors } = await openPdf(data)

  try {
    await page.getByRole('button', { name: 'Timer' }).click()
    await page.getByRole('radio', { name: 'Countdown' }).click()
    for (const minutes of [15, 25, 30, 45])
      await expect(page.getByRole('radio', { name: `${minutes} min`, exact: true })).toBeVisible()
    await page.getByRole('radio', { name: 'Custom' }).click()
    await expect(page.getByRole('button', { name: 'Start' })).toBeDisabled()
    await page.getByRole('textbox', { name: 'Countdown minutes' }).fill('0,05')
    await page.getByRole('button', { name: 'Start' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'running')
    expect(await shown(page)).toBeLessThanOrEqual(3)
    await expect(page.getByText("Time's up")).toBeVisible()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'finished')

    await expect
      .poll(() => sessions(data))
      .toMatchObject([{ mode: 'countdown', target_seconds: 3, seconds: 3, day: '2026-03-10' }])

    await page.getByRole('button', { name: 'Keep reading' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'running')
    await expect.poll(() => shown(page)).toBeGreaterThanOrEqual(1)
    await clock(page).hover()
    await page.getByRole('button', { name: 'Stop' }).click()
    await expect.poll(() => sessions(data).length).toBe(2)
    expect(sessions(data)[1]).toMatchObject({ mode: 'stopwatch', target_seconds: null })
    expect(sessions(data)[1].seconds).toBeGreaterThanOrEqual(1)
    expect(sessions(data)[0].id).not.toBe(sessions(data)[1].id)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('Discard deletes the saved time, and Undo brings the same session back', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-discard-'))
  const { app, page, errors } = await openPdf(data)
  const discarded = page.getByText('Reading time discarded')
  const undo = page.getByRole('button', { name: 'Undo', exact: true })

  try {
    // Paused: the row is stored already.
    await startStopwatch(page, 2)
    await pressInPill(page, 'Pause')
    await expect.poll(() => sessions(data)).toHaveLength(1)
    const [paused] = sessions(data)

    await pressInPill(page, 'Discard')
    await expect(discarded).toBeVisible()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'idle')
    expect(sessions(data)).toEqual([])

    await page.waitForTimeout(1500)
    await undo.click()

    await expect(
      page.getByText(`Saved ${minutesAndSeconds(paused.seconds)} of reading time`),
    ).toBeVisible()

    expect(sessions(data)).toEqual([paused])
    await expect(discarded).toHaveCount(0)

    // Running, and undone from the library, where the card shows the time again.
    await startStopwatch(page, 1)
    await pressInPill(page, 'Discard')
    await expect(discarded).toBeVisible()
    await page.getByRole('button', { name: 'Library' }).click()
    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()
    expect(sessions(data)).toEqual([paused])
    await undo.click()
    await expect.poll(() => sessions(data)).toHaveLength(2)

    // A finished countdown.
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await page.getByRole('button', { name: 'Timer' }).click()
    await page.getByRole('radio', { name: 'Countdown' }).click()
    await page.getByRole('radio', { name: 'Custom' }).click()
    await page.getByRole('textbox', { name: 'Countdown minutes' }).fill('0.05')
    await page.getByRole('button', { name: 'Start' }).click()
    await expect(page.getByText("Time's up")).toBeVisible()
    await expect.poll(() => sessions(data)).toHaveLength(3)
    await page.getByRole('button', { name: 'Discard' }).click()
    await expect(discarded).toBeVisible()
    expect(sessions(data)).toHaveLength(2)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('a discard that fails keeps the time and can be retried', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-retry-'))
  const { app, page } = await openPdf(data)
  const other = new DatabaseSync(join(data, 'dogear.db'))

  try {
    await startStopwatch(page, 1)
    await pressInPill(page, 'Pause')
    await expect.poll(() => sessions(data)).toHaveLength(1)

    // A second connection that holds the write lock makes the real delete fail.
    other.exec('BEGIN IMMEDIATE')
    await pressInPill(page, 'Discard')
    await expect(page.getByText(/^Could not discard your reading time/)).toBeVisible()
    expect(sessions(data)).toHaveLength(1)
    await page.getByRole('button', { name: 'Library' }).click()
    await expect(page.getByText(/^<1 min reading/)).toBeVisible()

    other.exec('ROLLBACK')
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(page.getByText('Reading time discarded')).toBeVisible()
    expect(sessions(data)).toEqual([])
    await expect(page.getByText(/^0 min reading/)).toBeVisible()
  } finally {
    other.close()
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('an Undo that fails keeps the time until a retry saves it', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-undo-retry-'))
  const { app, page } = await openPdf(data)
  const other = new DatabaseSync(join(data, 'dogear.db'))
  const failed = page.getByText(/^Could not save your reading time/)
  const retry = page.getByRole('button', { name: 'Retry', exact: true })

  try {
    await startStopwatch(page, 1)
    await pressInPill(page, 'Pause')
    await expect.poll(() => sessions(data)).toHaveLength(1)
    const stored = sessions(data)

    await pressInPill(page, 'Discard')
    await expect.poll(() => sessions(data)).toEqual([])

    other.exec('BEGIN IMMEDIATE')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(failed).toBeVisible()

    // A retry that fails too leaves the toast where it is, longer than other messages stay.
    await retry.click()
    await page.waitForTimeout(6000)
    await expect(failed).toHaveCount(1)
    expect(sessions(data)).toEqual([])

    other.exec('ROLLBACK')
    await retry.click()
    await expect(page.getByText(/^Saved /)).toBeVisible()
    await expect(failed).toHaveCount(0)
    expect(sessions(data)).toEqual(stored)
  } finally {
    other.close()
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('undoing a discard while the statistics are open updates them', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-undo-stats-'))
  const { app, page } = await openPdf(data)
  const allTime = page.getByRole('group', { name: 'All time' })

  try {
    await startStopwatch(page, 1)
    await pressInPill(page, 'Discard')
    await page.getByRole('button', { name: 'Library' }).click()
    await page.getByRole('button', { name: 'Statistics' }).click()
    await expect(allTime).toContainText('· 0 min')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(allTime).toContainText('· <1 min')
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('undoing the only session in the library puts its time back on the card', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-undo-card-'))
  const { app, page } = await openPdf(data)

  try {
    await startStopwatch(page, 1)
    await pressInPill(page, 'Discard')
    await page.getByRole('button', { name: 'Library' }).click()
    await expect(page.getByText(/^0 min reading/)).toBeVisible()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(page.getByText(/^<1 min reading/)).toBeVisible()
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('Stop saves once, so a failed save shows one error and no confirmation', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-failed-'))
  const { app, page } = await openPdf(data)

  try {
    const saves = await app.evaluateHandle(({ ipcMain }) => {
      const saves = { count: 0 }

      ipcMain.removeHandler('reading:session')

      ipcMain.handle('reading:session', () => {
        saves.count++

        throw new Error('Disk full.')
      })

      return saves
    })

    await startStopwatch(page, 1)
    await pressInPill(page, 'Stop')
    await expect(page.getByText(/^Could not save your reading time/)).toHaveCount(1)
    await expect(page.getByText(/^Saved /)).toHaveCount(0)
    expect(await saves.evaluate(({ count }) => count)).toBe(1)
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('the quiet timer expands on hover and keyboard focus without covering PDF text', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-timer-quiet-'))
  const { app, page, errors } = await openPdf(data)
  const idle = page.getByRole('button', { name: 'Timer', exact: true })
  const pill = page.locator('.reading-timer > .group')

  try {
    await page.getByRole('button', { name: 'Fit to width' }).click()
    await expect(page.locator('[data-page="1"] .textLayer span').first()).toBeVisible()
    await expect(idle).toHaveText('')
    await expect(idle).toHaveCSS('width', '34px')
    await expect(idle).toHaveCSS('height', '34px')

    // Put a real text line beside the control so the overlap assertion cannot pass vacuously.
    await page
      .locator('[data-page="1"] .textLayer span')
      .nth(2)
      .evaluate((element) => {
        const scroll = document.querySelector('.pdf-scroll')
        const timer = document.querySelector('.reading-timer')

        if (!scroll || !timer) throw new Error('The PDF reader and timer must be mounted.')

        const textBox = element.getBoundingClientRect()
        const timerBox = timer.getBoundingClientRect()

        scroll.scrollTop += textBox.y + textBox.height / 2 - (timerBox.y + timerBox.height / 2)
      })

    const checkOverlap = async (control: typeof idle): Promise<void> => {
      const bounds = await control.boundingBox()

      if (!bounds) throw new Error('The timer must be visible.')

      const textLefts = await page
        .locator('.pdf-page .textLayer span')
        .evaluateAll((spans, box) => {
          return spans.flatMap((span) => {
            const rect = span.getBoundingClientRect()

            return rect.width > 0 &&
              rect.height > 0 &&
              rect.top < box.y + box.height &&
              rect.bottom > box.y &&
              rect.top < window.innerHeight &&
              rect.bottom > 0
              ? [rect.left]
              : []
          })
        }, bounds)

      expect(textLefts.length).toBeGreaterThan(0)
      for (const left of textLefts) expect(bounds.x + bounds.width).toBeLessThan(left)
    }

    await checkOverlap(idle)
    await idle.click()
    await page.getByRole('button', { name: 'Start' }).click()
    await page.mouse.move(600, 300)
    await expect(pill).toHaveText(/^\d+:\d{2}$/)
    const collapsed = await pill.boundingBox()

    if (!collapsed) throw new Error('The running timer must be visible.')

    await checkOverlap(pill)
    await page.screenshot({ path: 'tests/e2e/screenshots/reader-timer-collapsed.png' })
    await clock(page).hover()

    await expect
      .poll(async () => (await pill.boundingBox())?.width)
      .toBeGreaterThan(collapsed.width)

    await expect(pill.locator('> div')).toHaveCSS('opacity', '1')
    const expanded = await pill.boundingBox()

    expect(expanded?.x).toBe(collapsed.x)
    await page.screenshot({ path: 'tests/e2e/screenshots/reader-timer.png' })
    await page.mouse.move(600, 300)
    await expect.poll(async () => (await pill.boundingBox())?.width).toBe(collapsed.width)

    // A mouse click must not hold the controls open after the pointer leaves.
    await clock(page).hover()
    const runningColor = await elementRgb(pill, 'backgroundColor')

    await page.getByRole('button', { name: 'Pause' }).click()
    await page.mouse.move(600, 300)
    const pausedColor = await elementRgb(pill, 'backgroundColor')

    expect(rgbDistance(pausedColor, runningColor)).toBeGreaterThan(120)

    expect(rgbDistance(pausedColor, await elementRgb(clock(page), 'color'))).toBeGreaterThan(120)
    await expect.poll(async () => (await pill.boundingBox())?.width).toBe(collapsed.width)
    await expect(pill).toHaveText(/^\d+:\d{2}$/)
    await checkOverlap(pill)
    await page.screenshot({ path: 'tests/e2e/screenshots/reader-timer-paused.png' })
    await clock(page).hover()
    await page.getByRole('button', { name: 'Resume' }).click()
    await page.mouse.move(600, 300)
    await expect.poll(async () => (await pill.boundingBox())?.width).toBe(collapsed.width)

    // The scroll area precedes the timer in tab order, including its clipped buttons.
    await page.locator('.pdf-scroll').focus()
    await page.keyboard.press('Tab')
    const pause = page.getByRole('button', { name: 'Pause' })

    await expect(pause).toBeFocused()
    expect(await pause.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
    await expect.poll(async () => (await pill.boundingBox())?.width).toBe(expanded?.width)
    await expect(pill.locator('> div')).toHaveCSS('opacity', '1')
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Stop' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Discard' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect.poll(async () => (await pill.boundingBox())?.width).toBe(collapsed.width)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(pill.locator('> div')).toHaveCSS('transition-property', 'none')
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

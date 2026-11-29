import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors, queryDb } from './helpers'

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

const clock = (page: Page) => page.getByRole('timer', { name: 'Tiempo de lectura' })

async function shown(page: Page): Promise<number> {
  const [minutes, seconds] = ((await clock(page).textContent()) ?? '').split(':').map(Number)

  return minutes * 60 + seconds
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
    await page.getByRole('button', { name: 'Temporizador' }).click()
    await page.getByRole('button', { name: 'Empezar' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'running')
    await expect.poll(() => shown(page)).toBeGreaterThanOrEqual(2)
    expect(sessions(data)).toEqual([])
    // Nobody paused or stopped: only the 15 second heartbeat can have saved this row.
    await expect.poll(() => sessions(data), { timeout: 25_000 }).toHaveLength(1)
    const [heartbeat] = sessions(data)

    expect(heartbeat).toMatchObject({ day: '2026-03-10', mode: 'stopwatch', target_seconds: null })
    expect(heartbeat.seconds).toBeGreaterThanOrEqual(14)
    expect(heartbeat.seconds).toBeLessThanOrEqual(30)
    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'paused')
    const paused = await shown(page)

    expect(paused).toBeGreaterThanOrEqual(heartbeat.seconds)
    await expect.poll(() => sessions(data)[0].seconds).toBe(paused)
    // Showing that a paused timer stands still takes real time to pass.
    await page.waitForTimeout(1500)
    expect(await shown(page)).toBe(paused)
    expect(sessions(data)[0].seconds).toBe(paused)
    await page.getByRole('button', { name: 'Reanudar' }).click()
    await expect.poll(() => shown(page)).toBeGreaterThan(paused)
    await page.screenshot({ path: 'tests/e2e/screenshots/reader-timer.png' })
    await page.getByRole('button', { name: 'Pausar' }).click()
    const second = await shown(page)

    await expect.poll(() => sessions(data)[0].seconds).toBe(second)
    expect(sessions(data)).toHaveLength(1)
    await page.getByRole('button', { name: 'Detener' }).click()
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
    await page.getByRole('button', { name: 'Temporizador' }).click()
    await page.getByRole('button', { name: 'Empezar' }).click()
    await expect.poll(() => shown(page)).toBeGreaterThanOrEqual(2)
    await page.getByRole('button', { name: 'Biblioteca' }).click()
    await expect(page.getByRole('heading', { name: 'Tu biblioteca' })).toBeVisible()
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
    await page.getByRole('button', { name: 'Temporizador' }).click()
    await page.getByRole('radio', { name: 'Cuenta atrás' }).click()
    for (const minutes of [15, 25, 30, 45])
      await expect(page.getByRole('radio', { name: `${minutes} min`, exact: true })).toBeVisible()
    await page.getByRole('radio', { name: 'Otra' }).click()
    await expect(page.getByRole('button', { name: 'Empezar' })).toBeDisabled()
    await page.getByRole('textbox', { name: 'Minutos de la cuenta atrás' }).fill('0,05')
    await page.getByRole('button', { name: 'Empezar' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'running')
    expect(await shown(page)).toBeLessThanOrEqual(3)
    await expect(page.getByText('Tiempo cumplido')).toBeVisible()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'finished')

    await expect
      .poll(() => sessions(data))
      .toMatchObject([{ mode: 'countdown', target_seconds: 3, seconds: 3, day: '2026-03-10' }])

    await page.getByRole('button', { name: 'Seguir leyendo' }).click()
    await expect(page.locator('.reading-timer')).toHaveAttribute('data-status', 'running')
    await expect(page.getByText('cronómetro', { exact: true })).toBeVisible()
    await expect.poll(() => shown(page)).toBeGreaterThanOrEqual(1)
    await page.getByRole('button', { name: 'Detener' }).click()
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

import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { bookCard, launch, importThroughDialog, collectErrors, queryDb } from './helpers'
import { formatDuration } from '@shared/format'

const at = (date: number): string => `2026-03-${String(date).padStart(2, '0')}T09:00:00`

const visitedOn = (data: string, day: string): number =>
  queryDb(data, 'SELECT page FROM page_visits WHERE day = ?', day).length

const card = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const filled = (page: Page) => page.locator('.heat-grid .heat-cell:not([data-level="0"])')

async function openStats(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Statistics' }).click()
  await expect(page.getByRole('heading', { name: 'Statistics' })).toBeVisible()
}

// Opens the book and rests on page 1 until its visit for `day` is saved.
async function readPageOne(app: ElectronApplication, data: string, day: string): Promise<Page> {
  const page = await app.firstWindow()

  await bookCard(page, 'Un paseo entre páginas').click()
  await expect(page.locator('[data-current-page="1"]')).toBeVisible()
  await expect.poll(() => visitedOn(data, day)).toBe(1)

  return page
}

test('three consecutive days make a streak of 3 and three filled heatmap cells, with the saved time', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-stats-'))
  let app: ElectronApplication | undefined

  try {
    app = await launch(data, at(10))
    let page = await app.firstWindow()

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await expect(bookCard(page, 'Un paseo entre páginas')).toBeVisible()
    await importThroughDialog(app, resolve('tests/fixtures/garden.epub'))
    await expect(bookCard(page, 'El jardín de las palabras')).toBeVisible()
    page = await readPageOne(app, data, '2026-03-10')
    // On the first day, also time the reading with the stopwatch.
    await page.getByRole('button', { name: 'Timer' }).click()
    await page.getByRole('button', { name: 'Start' }).click()

    await expect
      .poll(
        async () => (await page.getByRole('timer', { name: 'Reading time' }).textContent()) ?? '',
      )
      .toMatch(/^00:0[2-9]$/)

    await page.getByRole('timer', { name: 'Reading time' }).hover()
    await page.getByRole('button', { name: 'Pause' }).click()
    await page.getByRole('button', { name: 'Library' }).click()

    await expect
      .poll(() => queryDb<{ seconds: number }>(data, 'SELECT seconds FROM reading_sessions').length)
      .toBe(1)

    const seconds = queryDb<{ seconds: number }>(data, 'SELECT seconds FROM reading_sessions')[0]
      .seconds

    const time = formatDuration(seconds)

    await expect(bookCard(page, 'Un paseo entre páginas')).toContainText(`${time} reading`)

    await app.close()

    for (const date of [11, 12]) {
      app = await launch(data, at(date))
      page = await readPageOne(app, data, `2026-03-${date}`)
      await page.getByRole('button', { name: 'Library' }).click()
      if (date === 11) await app.close()
    }

    const errors = collectErrors(page)

    await openStats(page)
    await expect(card(page, 'Current streak')).toContainText('3 days')
    await expect(card(page, 'Longest streak')).toContainText('3 days')
    await expect(card(page, 'Today')).toContainText('1 page · 0 min')
    await expect(card(page, 'Last 7 days')).toContainText(`3 pages · ${time}`)
    await expect(card(page, 'All time')).toContainText(`3 pages · ${time}`)
    await expect(page.locator('.heat-grid .heat-cell')).toHaveCount(53 * 7)
    await expect(filled(page)).toHaveCount(3)

    expect(
      await filled(page).evaluateAll((cells) =>
        cells.map((cell) => (cell as HTMLElement).dataset.day),
      ),
    ).toEqual(['2026-03-10', '2026-03-11', '2026-03-12'])

    expect(
      await filled(page).evaluateAll((cells) =>
        cells.map((cell) => (cell as HTMLElement).dataset.level),
      ),
    ).toEqual(['4', '4', '4'])

    await filled(page).first().hover()
    await expect(page.getByRole('tooltip')).toHaveText(`March 10, 2026: 1 page, ${time}`)
    await page.getByRole('radio', { name: 'Minutes' }).click()
    await expect(filled(page)).toHaveCount(1)
    await expect(filled(page)).toHaveAttribute('data-day', '2026-03-10')
    await page.getByRole('radio', { name: 'Pages' }).click()
    await expect(filled(page)).toHaveCount(3)
    const row = page.getByRole('row', { name: /Un paseo entre páginas/ })

    await expect(row.getByRole('cell').nth(0)).toHaveText('PDF')
    await expect(row).toContainText('0%')
    await expect(row.getByRole('cell').nth(2)).toHaveText('3')
    await expect(row.getByRole('cell').nth(3)).toHaveText(time)
    await expect(row.getByRole('cell').nth(4)).toHaveText(/Mar 12, 2026/)

    const epubRow = page.getByRole('row', { name: /El jardín de las palabras/ })

    await expect(epubRow.getByRole('cell').nth(0)).toHaveText('EPUB')
    await page.mouse.move(0, 0)
    await page.screenshot({ path: 'tests/e2e/screenshots/stats.png' })
    expect(errors).toEqual([])
  } finally {
    await app?.close().catch(() => undefined)
    await rm(data, { recursive: true, force: true })
  }
})

test('a streak that last counted two days ago has ended, but stays the longest', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-stats-gap-'))
  let app: ElectronApplication | undefined

  try {
    app = await launch(data, at(10))
    let page = await app.firstWindow()

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await readPageOne(app, data, '2026-03-10')
    await app.close()
    app = await launch(data, at(12))
    page = await app.firstWindow()
    await openStats(page)
    await expect(card(page, 'Current streak')).toContainText('0 days')
    await expect(card(page, 'Longest streak')).toContainText('1 day')
    await expect(card(page, 'Today')).toContainText('0 pages')
    await expect(card(page, 'Last 7 days')).toContainText('1 page')
    await expect(filled(page)).toHaveCount(1)
  } finally {
    await app?.close().catch(() => undefined)
    await rm(data, { recursive: true, force: true })
  }
})

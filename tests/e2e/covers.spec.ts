import { test, expect, type Locator, type Page } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm, copyFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import {
  bookCard,
  launch,
  importThroughDialog,
  collectErrors,
  elementRgb,
  rgbDistance,
} from './helpers'
import { migrations } from '@main/database'

async function expectFormat(card: Locator, format: 'PDF' | 'EPUB'): Promise<void> {
  const badge = card.getByText(format, { exact: true })

  await expect(badge).toBeVisible()

  // A trial click fails when something, such as the cover image, lies over the badge.
  await badge.click({ trial: true })
}

const removeDetails = Array.from(
  migrations[6].matchAll(/ADD COLUMN (\w+)/g),
  ([, column]) => `ALTER TABLE books DROP COLUMN ${column};`,
).join('')

async function expectCovers(page: Page): Promise<void> {
  await expect(page.locator('.book-card')).toHaveCount(3)
  await expect(page.locator('.book-cover img')).toHaveCount(2)

  for (const title of ['Un paseo entre páginas', 'Un libro bajo el sol']) {
    const card = bookCard(page, title)
    const image = card.locator('.book-cover img')

    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0)

    await expect(card.locator('.book-cover strong')).toHaveCount(0)
  }

  const garden = bookCard(page, 'El jardín de las palabras')

  await expect(garden.locator('.book-cover img')).toHaveCount(0)
  await expect(garden.locator('.book-cover strong')).toHaveText('El jardín de las palabras')

  const walk = bookCard(page, 'Un paseo entre páginas')
  const sun = bookCard(page, 'Un libro bajo el sol')

  await expectFormat(walk, 'PDF')
  await expectFormat(sun, 'EPUB')
  await expectFormat(garden, 'EPUB')

  expect(
    rgbDistance(
      await elementRgb(walk.getByText('PDF', { exact: true }), 'backgroundColor'),
      await elementRgb(sun.getByText('EPUB', { exact: true }), 'backgroundColor'),
    ),
  ).toBeGreaterThan(0)

  await expect
    .poll(() =>
      page.evaluate(async () => (await window.dogear.listBooks()).map((book) => book.cover).sort()),
    )
    .toEqual(['none', 'ready', 'ready'])
}

test('PDF and EPUB covers persist without their sources and older books receive covers', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-covers-e2e-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    for (const [index, fixture] of ['walk.pdf', 'cover.epub', 'garden.epub'].entries()) {
      const source = join(data, fixture)

      await copyFile(resolve('tests/fixtures', fixture), source)
      await importThroughDialog(app, source)

      // The import still reads the source after the click.
      await expect(page.locator('.book-card')).toHaveCount(index + 1)
      await rm(source)
    }

    await expectCovers(page)
    expect(errors).toEqual([])
    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    const reopenedErrors = collectErrors(page)

    await expectCovers(page)
    await page.screenshot({ path: 'tests/e2e/screenshots/library-covers.png' })
    expect(reopenedErrors).toEqual([])

    // A ready cover whose file is gone is rendered again at the next launch.
    const walk = (await page.evaluate(() => window.dogear.listBooks())).find(
      (book) => book.format === 'pdf',
    )

    await app.close()
    await rm(join(data, 'library', walk!.id, 'cover.jpg'))
    app = await launch(data)
    page = await app.firstWindow()
    const repairErrors = collectErrors(page)

    await expectCovers(page)
    expect(repairErrors).toEqual([])

    // Reconstruct the database before covers to exercise backfill from the stored books alone.
    const books = await page.evaluate(() => window.dogear.listBooks())

    await app.close()
    const old = new DatabaseSync(join(data, 'dogear.db'))

    old.exec(removeDetails)
    old.exec('DROP TABLE settings; ALTER TABLE books DROP COLUMN cover; PRAGMA user_version = 4;')
    old.close()

    for (const book of books) await rm(join(data, 'library', book.id, 'cover.jpg'), { force: true })

    app = await launch(data)
    page = await app.firstWindow()
    const backfillErrors = collectErrors(page)

    await expectCovers(page)
    expect(backfillErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('books with short and long titles line up in a row and stay inside their cards', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-titles-e2e-'))
  const short = 'Emma'

  const long =
    'The life and strange surprising adventures of a reader who filled every shelf in the house ' +
    'and then started again with the books that nobody else had ever wanted to open'

  const unbroken = 'Annual_report_final_version_reviewed_and_signed_by_everyone_2026'
  const titles = [short, long, unbroken]
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(1200, 850)
    })

    for (const [index, title] of titles.entries()) {
      const source = join(data, `${index}.pdf`)
      const pdf = await PDFDocument.create()

      pdf.setTitle(title)
      pdf.setAuthor(`Author of ${title}`)
      pdf.addPage([400, 600])
      await writeFile(source, await pdf.save())
      await importThroughDialog(app, source)
      await expect(page.locator('.book-card')).toHaveCount(index + 1)
    }

    await expect(page.locator('.book-cover img')).toHaveCount(3)

    const cards = titles.map((title) => bookCard(page, title))

    const layouts = await Promise.all(
      cards.map(async (card) => ({
        cover: (await card.locator('.book-cover').boundingBox())!,
        title: (await card.getByRole('heading').boundingBox())!,
        progress: (await card.getByRole('progressbar').boundingBox())!,
        overflow: await card.evaluate((element) => element.scrollWidth - element.clientWidth),
      })),
    )

    const [first, ...others] = layouts

    for (const { cover, title, progress } of others) {
      expect(cover.y).toBeCloseTo(first.cover.y, 0)
      expect(progress.y).toBeCloseTo(first.progress.y, 0)

      // Two lines, plus what a fractional display scale rounds
      expect(title.height).toBeLessThan(first.title.height * 2 + 1)
    }

    expect(layouts.map(({ overflow }) => overflow)).toEqual([0, 0, 0])

    for (const card of cards) await expectFormat(card, 'PDF')

    for (const text of [long, `Author of ${long}`]) {
      await cards[1].getByText(text, { exact: true }).hover()
      await expect(page.getByRole('tooltip', { name: text, exact: true })).toBeVisible()
    }

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

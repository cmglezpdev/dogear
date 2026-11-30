import { test, expect, type Page } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors } from './helpers'

async function expectCovers(page: Page): Promise<void> {
  await expect(page.locator('.book-card')).toHaveCount(3)
  await expect(page.locator('.book-cover img')).toHaveCount(2)

  for (const title of ['Un paseo entre páginas', 'Un libro bajo el sol']) {
    const card = page.getByRole('button', { name: new RegExp(title) })
    const image = card.locator('.book-cover img')

    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0)

    await expect(card.locator('.book-cover strong')).toHaveCount(0)
  }

  const garden = page.getByRole('button', { name: /El jardín de las palabras/ })

  await expect(garden.locator('.book-cover img')).toHaveCount(0)
  await expect(garden.locator('.book-cover strong')).toHaveText('El jardín de las palabras')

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

    for (const fixture of ['walk.pdf', 'cover.epub', 'garden.epub']) {
      const source = join(data, fixture)

      await copyFile(resolve('tests/fixtures', fixture), source)
      await importThroughDialog(app, source)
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

import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { bookCard, collectErrors, expectEpubHeading, importThroughDialog, launch } from './helpers'

const storedBook = (page: Page) => page.evaluate(async () => (await window.dogear.listBooks())[0])

test('a book is renamed from its card, by mouse and by keyboard, and keeps its name', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-rename-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))

    const rename = page.getByRole('button', { name: 'Rename' })
    const title = page.getByRole('textbox', { name: 'Title' })

    await expect(rename).toHaveAccessibleDescription('Un paseo entre páginas')
    await expect(rename).toHaveCSS('opacity', '0')
    await bookCard(page, 'Un paseo entre páginas').hover()
    await expect(rename).toHaveCSS('opacity', '1')
    await rename.click()

    await expect(title).toBeFocused()
    await page.keyboard.type('Discarded')
    await expect(title).toHaveValue('Discarded')
    await page.keyboard.press('Escape')
    await expect(title).toBeHidden()
    await expect(rename).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(title).toHaveValue('Un paseo entre páginas')
    await title.fill('  ')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toHaveText('Enter a title.')
    await expect(title).toHaveAttribute('aria-invalid', 'true')
    await title.fill('A walk')

    await page.screenshot({
      path: 'tests/e2e/screenshots/details-rename.png',
      animations: 'disabled',
    })

    await page.keyboard.press('Enter')
    await expect(title).toBeHidden()

    const card = bookCard(page, 'A walk')

    await expect(card).toBeVisible()
    await expect(card).toContainText('Dogear')
    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    await expect(bookCard(page, 'A walk')).toBeVisible()

    await page.getByRole('button', { name: 'Rename' }).focus()
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: 'Title' }).fill('A longer walk')
    await page.getByRole('button', { name: 'All details…' }).click()
    await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('data-state', 'active')
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('A longer walk')
    await expect(page.locator('.reader-title')).toHaveText('A walk')
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('every detail of an open PDF can be edited without moving the page or stopping the reading', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-details-pdf-'))
  let app = await launch(data)

  try {
    const document = await PDFDocument.create()
    const font = await document.embedFont(StandardFonts.Helvetica)

    for (let number = 1; number <= 300; number++) {
      const sheet = document.addPage([400, 500])

      sheet.drawText(`Sheet number ${number}`, { x: 40, y: 400, size: 20, font })

      for (let line = 0; line < 12; line++)
        sheet.drawText(
          Array.from({ length: 6 }, (_, word) =>
            Math.sin(number * 1000 + line * 10 + word)
              .toString(36)
              .slice(3),
          ).join(' '),
          { x: 40, y: 360 - line * 20, size: 6, font },
        )
    }

    const source = join(data, 'newsletter.pdf')

    await writeFile(source, await document.save({ useObjectStreams: false }))

    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, source)
    await bookCard(page, 'newsletter').click()
    await expect(page.locator('[data-page="1"] .textLayer')).toContainText('Sheet number 1')

    await page.getByRole('spinbutton', { name: 'Go to page' }).fill('40')
    await page.getByRole('spinbutton', { name: 'Go to page' }).press('Enter')
    await expect(page.locator('[data-page="40"] .textLayer')).toContainText('Sheet number 40')

    await page.getByRole('button', { name: 'Edit details' }).click()

    const field = (name: string) => page.getByRole('textbox', { name, exact: true })
    const save = page.getByRole('button', { name: 'Save', exact: true })

    await expect(page.getByText('Imported from newsletter.pdf')).toBeVisible()
    await expect(field('Title')).toHaveValue('newsletter')
    await expect(save).toBeDisabled()
    await expect(field('Series')).toBeHidden()

    await field('Title').fill('Issue 42')
    await field('Title').press('End')
    await field('Title').press('ArrowLeft')
    await field('Title').press('PageDown')
    await field('Title').press('-')
    await expect(field('Title')).toHaveValue(/-/)
    await expect(page.locator('[data-current-page="40"]')).toBeVisible()
    await field('Title').fill('Issue 42')

    await page.getByRole('tab', { name: 'Contents' }).click()
    await page.getByRole('tab', { name: 'Details' }).click()
    await expect(field('Title')).toHaveValue('Issue 42')
    await page.getByRole('button', { name: 'Show panel' }).click()
    await expect(field('Title')).toBeHidden()
    await page.getByRole('button', { name: 'Show panel' }).click()
    await expect(page.getByRole('tab', { name: /^Notes/ })).toHaveAttribute('data-state', 'active')
    await page.getByRole('tab', { name: 'Details' }).click()
    await expect(field('Title')).toHaveValue('Issue 42')

    await field('Authors').fill('Ada Example, Bo Sample')
    await field('Description').fill('Why small tools win.\n\nAnd when.')
    await field('Publisher or site').fill('The Weekly Build')
    await field('Language').fill('en')
    await field('Source link').fill('https://example.com/42')
    await page.getByRole('button', { name: 'Book details' }).click()
    await field('Series').fill('Issues')
    await field('Number').fill('42')

    await field('Title').fill('')
    await field('Published').fill('2026-13')
    await save.click()
    await expect(page.getByText('Enter a title.')).toBeVisible()
    await expect(field('Published')).toHaveAttribute('aria-invalid', 'true')

    await expect(field('Published')).toHaveAccessibleDescription(
      'A year alone is fine. Use a year, YYYY-MM or YYYY-MM-DD.',
    )

    await page.screenshot({ path: 'tests/e2e/screenshots/details-errors.png' })

    expect(await storedBook(page)).toMatchObject({ title: 'newsletter', author: null })

    await field('Title').fill('Issue 42')
    await field('Published').fill('2026-03')

    const canvas = await page.locator('[data-page="40"] canvas').elementHandle()

    await save.click()
    await expect(save).toBeDisabled()
    await expect(page.locator('.reader-title')).toHaveText('Issue 42')
    await page.screenshot({ path: 'tests/e2e/screenshots/details-saved.png' })

    const details = {
      title: 'Issue 42',
      author: 'Ada Example, Bo Sample',
      description: 'Why small tools win.\n\nAnd when.',
      publisher: 'The Weekly Build',
      published: '2026-03',
      language: 'en',
      source_url: 'https://example.com/42',
      series: 'Issues',
      series_number: 42,
      isbn: null,
    }

    expect(await storedBook(page)).toMatchObject(details)

    await expect(page.locator('[data-current-page="40"]')).toBeVisible()
    expect(await canvas?.evaluate((element) => element.isConnected)).toBe(true)

    for (const number of ['300', '150', '220']) {
      await page.getByRole('spinbutton', { name: 'Go to page' }).fill(number)
      await page.getByRole('spinbutton', { name: 'Go to page' }).press('Enter')

      await expect(page.locator(`[data-page="${number}"] .textLayer`)).toContainText(
        `Sheet number ${number}`,
      )
    }

    await field('Title').fill('Not this')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(field('Title')).toHaveValue('Issue 42')
    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()

    const reopenedErrors = collectErrors(page)

    expect(await storedBook(page)).toMatchObject(details)
    await bookCard(page, 'Issue 42').click()
    await expect(page.locator('[data-page="220"] .textLayer')).toContainText('Sheet number 220')
    await page.getByRole('button', { name: 'Edit details' }).click()

    await expect(page.getByRole('textbox', { name: 'Number', exact: true })).toHaveValue('42')
    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('an open EPUB keeps its place and goes on after its details are saved', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-details-epub-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/garden.epub'))
    await bookCard(page, 'El jardín de las palabras').click()
    await expectEpubHeading(page, 'El umbral')
    await page.getByRole('button', { name: 'Edit details' }).click()

    const content = page.locator('.epub-content')

    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

    const cfi = await content.getAttribute('data-cfi')
    const view = await page.locator('foliate-view').elementHandle()

    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('The garden of words')
    await page.getByRole('textbox', { name: 'Publisher or site' }).fill('Dogear Press')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.reader-title')).toHaveText('The garden of words')
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()

    expect(await content.getAttribute('data-cfi')).toBe(cfi)
    expect(await view?.evaluate((element) => element.isConnected)).toBe(true)

    await page.getByRole('button', { name: 'Next' }).click()
    await expect(content).not.toHaveAttribute('data-cfi', cfi ?? '')
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

    const last = await content.getAttribute('data-cfi')

    expect(errors).toEqual([])
    await app.close()
    app = await launch(data)
    page = await app.firstWindow()

    const reopenedErrors = collectErrors(page)

    expect(await storedBook(page)).toMatchObject({ publisher: 'Dogear Press', language: 'es' })
    await bookCard(page, 'The garden of words').click()
    await page.getByRole('button', { name: 'Edit details' }).click()
    await expect(page.locator('.epub-content')).toHaveAttribute('data-cfi', last ?? '')
    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('a card shows the details of an older book as soon as they are read', async () => {
  test.skip(process.platform === 'win32', 'Windows has no pipe that can stand in for a file.')

  const data = await mkdtemp(join(tmpdir(), 'dogear-older-'))
  let app = await launch(data)

  try {
    await importThroughDialog(app, resolve('tests/fixtures/garden.epub'))

    const library = await app.firstWindow()

    await expect(library.getByText('1 book', { exact: true })).toBeVisible()

    const { id } = await storedBook(library)

    await app.close()

    const db = new DatabaseSync(join(data, 'dogear.db'))

    db.exec("UPDATE books SET title = 'garden', cover = 'none', details_read = 0")
    db.close()

    // The app waits on a pipe until the test writes the book, so the first list is always older.
    const path = join(data, 'library', id, 'book.epub')
    const bytes = await readFile(path)

    await rm(path)
    execFileSync('mkfifo', [path])

    app = await launch(data)

    const page = await app.firstWindow()

    await expect(page.getByRole('heading', { name: 'garden', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Rename' }).focus()
    await page.keyboard.press('Enter')

    const title = page.getByRole('textbox', { name: 'Title' })

    await expect(title).toHaveValue('garden')
    await writeFile(path, bytes)
    await expect(page.getByRole('heading', { name: 'El jardín de las palabras' })).toBeVisible()
    await expect(title).toHaveValue('El jardín de las palabras')
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

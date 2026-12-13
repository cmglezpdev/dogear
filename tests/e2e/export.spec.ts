import { test, expect, type Locator, type Page } from '@playwright/test'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import {
  answerSaveDialog,
  bookCard,
  collectErrors,
  expectEpubHeading,
  fillEditor,
  importThroughDialog,
  launch,
  queryDb,
  selectEpubHeading,
  selectWithMouse,
} from './helpers'

// Opens the dialog as a reader does: the button shows once the pointer is on the card.
async function openExport(page: Page, title: string): Promise<Locator> {
  const button = page.getByRole('button', { name: `Export ${title}`, exact: true })

  await expect(button).toHaveCSS('opacity', '0')
  await bookCard(page, title).hover()
  await expect(button).toHaveCSS('opacity', '1')
  await button.click()

  const dialog = page.getByRole('dialog', { name: 'Export book' })

  await expect(dialog).toContainText(title)

  return dialog
}

test('a PDF exports with the marks the reader picks, and the library copy stays as it was', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-export-pdf-'))
  const app = await launch(data)
  const title = 'Un paseo entre páginas'

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await bookCard(page, title).click()

    // A yellow highlight with a comment
    const phrase = page
      .locator('[data-page="1"] .textLayer')
      .getByText('Pagina 1: El jardin de las palabras', { exact: true })

    await expect(phrase).toBeVisible()
    await selectWithMouse(page, phrase)
    await page.getByRole('button', { name: 'Add comment', exact: true }).click()
    await page.getByRole('textbox', { name: 'Comment' }).fill('Un comienzo')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.pdf-highlight')).toHaveCount(1)

    // A red stroke
    await page.getByRole('radio', { name: 'Pen', exact: true }).click()

    await page
      .getByRole('radiogroup', { name: 'Ink color' })
      .getByRole('radio', { name: 'Red', exact: true })
      .click()

    const paper = await page.locator('[data-page="1"]').boundingBox()

    if (!paper) throw new Error('Page not visible')

    await page.mouse.move(paper.x + paper.width * 0.2, paper.y + paper.height * 0.3)
    await page.mouse.down()

    await page.mouse.move(paper.x + paper.width * 0.5, paper.y + paper.height * 0.35, { steps: 20 })

    await page.mouse.up()
    await expect(page.locator('.ink-stroke')).toHaveCount(1)

    // A sticky note
    await page.getByRole('radio', { name: 'Sticky note', exact: true }).click()
    await page.mouse.click(paper.x + paper.width * 0.78, paper.y + paper.height * 0.36)
    await fillEditor(page.getByRole('textbox', { name: 'Comment', exact: true }), 'Volver aquí')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.pdf-note-marker')).toHaveCount(1)

    await page.getByRole('button', { name: 'Library' }).click()

    // Canceling the system dialog keeps the choices
    const dialog = await openExport(page, title)

    await expect(dialog.getByRole('checkbox', { name: 'Highlights' })).toHaveAccessibleDescription(
      '1',
    )

    await expect(
      dialog.getByRole('checkbox', { name: 'Notes and comments' }),
    ).toHaveAccessibleDescription('2')

    await expect(dialog.getByRole('checkbox', { name: 'Drawings' })).toHaveAccessibleDescription(
      '1',
    )

    await page.screenshot({
      path: 'tests/e2e/screenshots/export-dialog.png',
      animations: 'disabled',
    })

    await answerSaveDialog(app, null)
    await dialog.getByRole('button', { name: 'Red', exact: true }).click()
    await dialog.getByRole('button', { name: 'Export…' }).click()
    await expect(dialog.getByRole('button', { name: 'Export…' })).toBeEnabled()

    await expect(dialog.getByRole('button', { name: 'Red', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )

    const destination = join(data, 'Paseo.pdf')

    await answerSaveDialog(app, destination)
    await dialog.getByRole('button', { name: 'Export…' }).click()
    await expect(page.getByText('Exported Paseo.pdf.')).toBeVisible()
    await expect(dialog).toBeHidden()

    // The red stroke was left out
    const exported = await PDFDocument.load(await readFile(destination))
    const annotations = exported.getPage(0).node.Annots()

    const subtypes = annotations
      ?.asArray()
      .map((ref) => /\/Subtype \/(\w+)/.exec(String(exported.context.lookup(ref)))?.[1])

    expect(subtypes).toEqual(['Highlight', 'Text'])

    // The library still holds the original bytes
    const [{ id }] = queryDb<{ id: string }>(data, 'SELECT id FROM books')

    expect(await readFile(join(data, 'library', id, 'book.pdf'))).toEqual(
      await readFile(resolve('tests/fixtures/walk.pdf')),
    )

    expect((await readdir(join(data, 'library', id))).sort()).toEqual(['book.pdf', 'cover.jpg'])
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('an exported EPUB shows its highlights and notes to any reader, Dogear included', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-export-epub-'))
  const app = await launch(data)
  const title = 'El jardín de las palabras'

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/garden.epub'))
    await bookCard(page, title).click()
    await expectEpubHeading(page, 'El umbral')
    await selectEpubHeading(page)
    await page.getByRole('button', { name: 'Add comment', exact: true }).click()
    await page.getByRole('textbox', { name: 'Comment' }).fill('La entrada')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeHidden()
    await page.getByRole('button', { name: 'Library' }).click()

    // Export, with the keyboard
    const button = page.getByRole('button', { name: `Export ${title}`, exact: true })

    await bookCard(page, title).focus()
    await page.keyboard.press('Tab')
    await expect(button).toBeFocused()
    await expect(button).toHaveCSS('opacity', '1')
    await page.keyboard.press('Enter')

    const dialog = page.getByRole('dialog', { name: 'Export book' })
    const destination = join(data, 'Jardín.epub')

    await expect(dialog.getByRole('checkbox', { name: 'Drawings' })).toHaveCount(0)
    await answerSaveDialog(app, destination)
    await dialog.getByRole('button', { name: 'Export…' }).click()
    await expect(page.getByText('Exported Jardín.epub.')).toBeVisible()
    await expect(dialog).toBeHidden()

    // The new file is another book, which carries the marks in its own text
    await importThroughDialog(app, destination)
    await expect(page.locator('.book-card')).toHaveCount(2)
    await page.locator('.book-card').filter({ hasText: '0 notes' }).click()

    const inBook = async (find: (frame: ReturnType<Page['mainFrame']>) => Promise<boolean>) =>
      expect
        .poll(async () => {
          for (const frame of page.frames())
            // Foliate can replace a section frame in the middle of a check.
            if (frame.url().startsWith('blob:') && (await find(frame).catch(() => false)))
              return true

          return false
        })
        .toBe(true)

    await inBook(
      async (frame) =>
        (await frame
          .locator('h1 span', { hasText: 'El umbral' })
          .evaluate((element) => getComputedStyle(element).backgroundColor, null, {
            timeout: 500,
          })) === 'rgb(241, 204, 67)',
    )

    await page.screenshot({ path: 'tests/e2e/screenshots/export-epub.png' })

    await inBook(async (frame) => {
      await frame.getByRole('link', { name: '[1]' }).click({ timeout: 500 })

      return true
    })

    await inBook((frame) => frame.getByRole('heading', { name: 'Notes' }).isVisible())
    await inBook((frame) => frame.getByText('La entrada', { exact: true }).isVisible())
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

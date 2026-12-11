import { test, expect, type Locator, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  launch,
  importThroughDialog,
  collectErrors,
  fillEditor,
  selectWithMouse,
  queryDb,
} from './helpers'

async function draw(
  page: Page,
  start: { x: number; y: number },
  end: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 20 })
  await page.mouse.up()
}

test('PDF highlights keep their quote, comment and geometry through zoom and relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-pdf-marks-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    const phrase = page
      .locator('[data-page="1"] .textLayer')
      .getByText('Pagina 1: El jardin de las palabras', { exact: true })

    await expect(phrase).toBeVisible()

    await selectWithMouse(page, phrase)
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeVisible()

    await page
      .getByRole('dialog', { name: 'Edit note' })
      .getByRole('radio', { name: 'Yellow', exact: true })
      .click()

    await expect(page.locator('.pdf-highlight')).toHaveCount(1)
    const mark = page.locator('.pdf-highlight')

    const verifyCoverage = async (): Promise<void> => {
      const text = await phrase.evaluate((element) => {
        const range = document.createRange()

        range.selectNodeContents(element)
        const rect = range.getBoundingClientRect()

        return { x: rect.x, y: rect.y, width: rect.width }
      })

      const highlight = await mark.boundingBox()

      expect(text).not.toBeNull()
      expect(highlight).not.toBeNull()
      if (!text || !highlight) return

      expect(Math.abs(text.x - highlight.x)).toBeLessThan(3)
      expect(Math.abs(text.y - highlight.y)).toBeLessThan(3)
      expect(Math.abs(text.width - highlight.width)).toBeLessThan(4)
    }

    await verifyCoverage()
    await phrase.click()
    await fillEditor(page.getByRole('textbox', { name: 'Comment' }), 'Un comienzo para recordar')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await expect(page.locator('canvas[data-rendered=true]').first()).toBeVisible()
    await verifyCoverage()

    await page.getByRole('button', { name: 'Show panel' }).click()
    const note = page.locator('.note-item').first()

    await expect(note).toContainText('Pagina 1: El jardin de las palabras')
    await expect(note).toContainText('Page 1')

    await expect(note.locator('.rich-text-content')).toHaveText('Un comienzo para recordar')

    await page.getByRole('spinbutton', { name: 'Go to page' }).fill('7')
    await page.getByRole('spinbutton', { name: 'Go to page' }).press('Enter')
    await expect(page.locator('[data-current-page="7"]')).toBeVisible()
    await note.getByRole('button', { name: /^Go to/ }).click()
    await expect(page.locator('[data-current-page="1"]')).toBeVisible()
    await expect(page.locator('.pdf-highlight.mark-flash')).toBeVisible()

    const filter = page.getByRole('radiogroup', { name: 'Filter by color', exact: true })

    await filter.getByRole('radio', { name: 'Blue', exact: true }).click()
    await expect(page.locator('.note-item')).toHaveCount(0)
    await filter.getByRole('radio', { name: 'All', exact: true }).click()
    await expect(page.locator('.note-item')).toHaveCount(1)

    const noteColors = note.getByRole('radiogroup', { name: 'Note color', exact: true })

    await noteColors.getByRole('radio', { name: 'Green', exact: true }).click()

    await expect(noteColors.getByRole('radio', { name: 'Green', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    await noteColors.getByRole('radio', { name: 'Green', exact: true }).click()

    await expect(noteColors.getByRole('radio', { name: 'Green', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    await note.getByRole('button', { name: 'Edit comment' }).focus()

    await expect(
      noteColors.getByRole('radio', { name: 'Green', exact: true }).locator('svg'),
    ).toBeVisible()

    await expect(
      noteColors.getByRole('radio', { name: 'Yellow', exact: true }).locator('svg'),
    ).toHaveCount(0)

    await expect(page.locator('.pdf-highlight')).toHaveCSS('background-color', 'rgb(128, 188, 121)')
    await note.getByRole('button', { name: 'Edit comment' }).click()
    await expect(note.getByRole('button', { name: 'Save comment' })).toBeDisabled()

    await fillEditor(note.getByRole('textbox', { name: 'Note comment' }), 'Revisión del jardín')

    await note.getByRole('button', { name: 'Save comment' }).click()

    await expect(page.locator('body')).not.toContainText(
      /Key idea|Important|Example or fact|To review|Meaning/i,
    )

    await page.getByRole('button', { name: 'Fit to width' }).click()

    await page.getByRole('radio', { name: 'Sticky note', exact: true }).click()
    const paper = await page.locator('[data-page="1"]').boundingBox()

    if (!paper) throw new Error('Page not visible')

    await page.mouse.click(paper.x + paper.width * 0.78, paper.y + paper.height * 0.36)

    await fillEditor(
      page.getByRole('textbox', { name: 'Comment', exact: true }),
      'Volver a esta idea',
    )

    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.pdf-note-marker')).toHaveCount(1)
    await page.getByRole('button', { name: 'Open sticky note: Volver a esta idea' }).click()

    await expect(page.getByRole('textbox', { name: 'Comment', exact: true })).toHaveText(
      'Volver a esta idea',
    )

    await page.getByRole('button', { name: 'Close', exact: true }).click()

    await page.getByRole('radio', { name: 'Pen', exact: true }).click()

    await page
      .getByRole('radiogroup', { name: 'Ink color', exact: true })
      .getByRole('radio', { name: 'Red', exact: true })
      .click()

    const inkPage = await page.locator('[data-page="1"]').boundingBox()

    if (!inkPage) throw new Error('Page not visible')

    const point = (x: number, y: number) => ({
      x: inkPage.x + inkPage.width * x,
      y: inkPage.y + inkPage.height * y,
    })

    await draw(page, point(0.2, 0.3), point(0.5, 0.35))
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await expect(page.locator('.ink-stroke')).toHaveAttribute('stroke', '#ee7773')
    await draw(page, point(0.25, 0.45), point(0.55, 0.45))
    await expect(page.locator('.ink-stroke')).toHaveCount(2)
    await page.getByRole('button', { name: 'Undo last stroke' }).click()
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await draw(page, point(0.25, 0.5), point(0.55, 0.55))
    await expect(page.locator('.ink-stroke')).toHaveCount(2)

    await page.getByRole('radio', { name: 'Eraser', exact: true }).click()
    const eraserPage = await page.locator('[data-page="1"]').boundingBox()

    if (!eraserPage) throw new Error('Page not visible')

    await draw(
      page,
      { x: eraserPage.x + eraserPage.width * 0.32, y: eraserPage.y + eraserPage.height * 0.28 },
      { x: eraserPage.x + eraserPage.width * 0.32, y: eraserPage.y + eraserPage.height * 0.38 },
    )

    await expect(page.locator('.ink-stroke')).toHaveCount(1)

    await page.getByRole('radio', { name: 'Eraser', exact: true }).click()
    await selectWithMouse(page, phrase)
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeVisible()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.locator('.note-item')).toHaveCount(3)

    await test.step('search notes by text and colour', async () => {
      const search = page.getByRole('searchbox', { name: 'Search notes' })
      const notesTab = page.getByRole('tab', { name: /^Notes/ })

      await expect(notesTab).toHaveText('Notes 3')
      await search.fill('REVISION')
      await expect(page.locator('.note-item')).toHaveCount(1)
      await expect(page.locator('.note-item')).toContainText('Revisión del jardín')
      await expect(notesTab).toHaveText('Notes 1')
      await filter.getByRole('radio', { name: 'Yellow', exact: true }).click()
      await expect(page.locator('.note-item')).toHaveCount(0)
      await expect(notesTab).toHaveText('Notes 0')
      await expect(page.getByText('No notes match your search.')).toBeVisible()
      await filter.getByRole('radio', { name: 'Green', exact: true }).click()
      await expect(page.locator('.note-item')).toHaveCount(1)
      await filter.getByRole('radio', { name: 'All', exact: true }).click()
      await search.fill('inexistente')
      await expect(page.locator('.note-item')).toHaveCount(0)
      await expect(page.getByText('No notes match your search.')).toBeVisible()
      await search.fill('')
      await expect(page.locator('.note-item')).toHaveCount(3)
      await expect(notesTab).toHaveText('Notes 3')
    })

    await page.screenshot({ path: 'tests/e2e/screenshots/pdf-marks.png' })
    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await expect(page.locator('.pdf-highlight')).toHaveCount(1)
    await expect(page.locator('.ink-stroke')).toHaveCount(1)

    await page
      .locator('[data-page="1"] .textLayer')
      .getByText('Pagina 1: El jardin de las palabras', { exact: true })
      .click()

    await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveText('Revisión del jardín')

    await page.getByRole('button', { name: 'Close', exact: true }).click()

    await expect(
      page.getByRole('button', { name: 'Open sticky note: Volver a esta idea' }),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Library' }).click()

    await expect(page.getByRole('button', { name: /Un paseo entre páginas/ })).toContainText(
      '3 notes',
    )

    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    if (
      (await page.getByRole('button', { name: 'Show panel' }).getAttribute('aria-expanded')) !==
      'true'
    )
      await page.getByRole('button', { name: 'Show panel' }).click()

    await page
      .locator('.note-item')
      .filter({ hasText: 'Pagina 1: El jardin de las palabras' })
      .getByRole('button', { name: 'Delete note' })
      .click()

    await expect(page.locator('.pdf-highlight')).toHaveCount(0)

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await expect(page.locator('.pdf-highlight')).toHaveCount(0)
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await expect(page.locator('.pdf-note-marker')).toHaveCount(1)

    await page.getByRole('button', { name: 'Show panel' }).click()
    await expect(page.locator('.note-item')).toHaveCount(2)
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('rich comments persist formatting and reject unsafe links', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-rich-comments-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    const phrase = page
      .locator('[data-page="1"] .textLayer')
      .getByText('Pagina 1: El jardin de las palabras', { exact: true })

    await expect(phrase).toBeVisible()
    await selectWithMouse(page, phrase)
    await page.getByRole('button', { name: 'Add comment', exact: true }).click()
    const editor = page.getByRole('textbox', { name: 'Comment', exact: true })

    await expect(editor).toBeFocused()
    await editor.press('ControlOrMeta+b')
    await editor.pressSequentially('Una idea en negrita')
    const background = (name: string) =>
      page
        .getByRole('button', { name, exact: true })
        .evaluate((element) => getComputedStyle(element).backgroundColor)

    expect(await background('Bold')).not.toBe(await background('Italic'))
    await editor.press('ControlOrMeta+b')
    await editor.press('Enter')
    await editor.pressSequentially('- un elemento')
    await editor.press('Enter')
    await editor.press('Enter')
    await page.getByRole('button', { name: 'Link', exact: true }).click()

    await page.getByRole('textbox', { name: 'Link address' }).fill('https://example.com/lectura')

    await page.getByRole('textbox', { name: 'Link address' }).press('Enter')
    await editor.pressSequentially('Lectura')
    await expect(editor.locator('strong')).toHaveText('Una idea en negrita')
    await expect(editor.locator('li')).toHaveText('un elemento')
    await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com/lectura')
    await expect(page.locator('[data-current-page="1"]')).toBeVisible()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('button', { name: 'Show panel' }).click()
    const note = page.locator('.note-item').first()

    await note.getByRole('button', { name: 'Edit comment' }).click()
    const noteEditor = note.getByRole('textbox', { name: 'Note comment' })

    await noteEditor.press('ControlOrMeta+End')
    await noteEditor.press('ArrowRight')
    await noteEditor.press('Space')
    await expect(page.locator('[data-current-page="1"]')).toBeVisible()
    await note.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(note.locator('strong')).toHaveText('Una idea en negrita')
    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    const relaunchedErrors = collectErrors(page)

    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await page.getByRole('button', { name: 'Show panel' }).click()
    const restored = page.locator('.note-item').first()

    await expect(restored.locator('strong')).toHaveText('Una idea en negrita')
    await expect(restored.locator('li')).toHaveText('un elemento')
    const link = restored.getByRole('link', { name: 'Lectura', exact: true })

    await expect(link).toHaveAttribute('href', 'https://example.com/lectura')
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', /noopener/)

    await page.evaluate(async () => {
      const [book] = await window.dogear.listBooks()

      await window.dogear.createAnnotation({
        book_id: book.id,
        locator: { kind: 'pdf', page: 1 },
        color: 'yellow',
        mark: { type: 'note', point: { x: 0.8, y: 0.4 } },
        body: '[x](javascript:alert(1)) [correo](mailto:lector@example.com)',
      })
    })

    await page.getByRole('button', { name: 'Library' }).click()
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    if (
      (await page.getByRole('button', { name: 'Show panel' }).getAttribute('aria-expanded')) !==
      'true'
    )
      await page.getByRole('button', { name: 'Show panel' }).click()

    await expect(page.locator('.note-item')).toHaveCount(2)
    await expect(page.locator('.note-item a[href^="javascript:"]')).toHaveCount(0)
    await expect(page.locator('.note-item').filter({ hasText: 'Sticky note' })).toContainText('x')
    const appUrl = page.url()

    await app.evaluate(({ shell }) => {
      const opened: string[] = []

      Object.assign(globalThis, { opened })

      shell.openExternal = async (url) => {
        opened.push(url)
      }
    })

    const stickyNote = page.locator('.note-item').filter({ hasText: 'Sticky note' })

    await stickyNote.getByText('x', { exact: true }).click()
    await stickyNote.getByRole('link', { name: 'correo', exact: true }).click()
    await link.click()
    await expect(page).toHaveURL(appUrl)
    expect(app.windows()).toHaveLength(1)

    await expect
      .poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened))
      .toEqual(['mailto:lector@example.com', 'https://example.com/lectura'])

    await expect(page.locator('[data-page="1"] canvas[data-rendered=true]')).toBeVisible()
    await page.screenshot({ path: 'tests/e2e/screenshots/pdf-rich-comments.png' })
    expect(relaunchedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

// Fires a paste of plain text, which is how a large comment gets into the editor quickly.
async function pasteText(editor: Locator, text: string): Promise<void> {
  await editor.evaluate((element, pasted) => {
    const data = new DataTransfer()

    data.setData('text/plain', pasted)

    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, text)
}

test('comment editors fix scheme-less links, refuse oversized comments and keep drafts apart from colours', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-comment-edges-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    const phrase = page
      .locator('[data-page="1"] .textLayer')
      .getByText('Pagina 1: El jardin de las palabras', { exact: true })

    await expect(phrase).toBeVisible()
    await selectWithMouse(page, phrase)
    const popover = page.getByRole('dialog', { name: 'Edit note' })

    await popover.getByRole('button', { name: 'Add comment', exact: true }).click()
    const editor = popover.getByRole('textbox', { name: 'Comment', exact: true })

    // Clicking the label puts the caret back in the editor
    await expect(editor).toBeFocused()
    await popover.getByRole('button', { name: 'Close', exact: true }).focus()
    await expect(editor).not.toBeFocused()
    await popover.locator('label').filter({ hasText: 'Comment' }).click()
    await expect(editor).toBeFocused()

    // An address without a scheme becomes https
    await editor.pressSequentially('Lectura')
    await editor.press('ControlOrMeta+a')
    await popover.getByRole('button', { name: 'Link', exact: true }).click()
    const address = page.getByRole('textbox', { name: 'Link address' })

    await address.fill('example.com')
    await address.press('Enter')
    await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com')

    // An address the schema refuses keeps the popover open and says why
    await editor.press('ControlOrMeta+a')
    await popover.getByRole('button', { name: 'Link', exact: true }).click()
    await address.fill('javascript:alert(1)')
    await address.press('Enter')
    await expect(page.getByText('Use an http, https or mailto address.')).toBeVisible()
    await expect(address).toHaveAttribute('aria-invalid', 'true')

    // The refused address keeps the focus, so correcting it cannot type over the comment
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    )

    await expect(address).toBeFocused()
    await address.fill('https://example.com/otra')
    await expect(page.getByText('Use an http, https or mailto address.')).toBeHidden()
    await expect(address).toHaveAttribute('aria-invalid', 'false')
    await address.press('Enter')
    await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com/otra')

    // A comment over the stored limit cannot be saved
    const save = popover.getByRole('button', { name: 'Save', exact: true })

    await editor.press('ControlOrMeta+a')
    await pasteText(editor, 'a'.repeat(100001))
    await expect(popover.getByText('The comment is too long.')).toBeVisible()
    await expect(save).toBeDisabled()
    await editor.press('ControlOrMeta+a')
    await editor.pressSequentially('Comment original')
    await expect(popover.getByText('The comment is too long.')).toBeHidden()
    await save.click()

    // The notes panel applies the same limit, and a colour change leaves the draft alone
    await page.getByRole('button', { name: 'Show panel' }).click()
    const note = page.locator('.note-item').first()

    await note.getByRole('button', { name: 'Edit comment' }).click()
    const noteEditor = note.getByRole('textbox', { name: 'Note comment' })

    await noteEditor.press('ControlOrMeta+End')
    await noteEditor.pressSequentially(' borrador')
    await note.getByRole('radio', { name: 'Red', exact: true }).click()
    await expect(note.getByRole('radio', { name: 'Red', exact: true })).toBeChecked()
    await note.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(note).toContainText('Comment original')
    await expect(note).not.toContainText('borrador')

    await note.getByRole('button', { name: 'Edit comment' }).click()
    await noteEditor.press('ControlOrMeta+a')
    await pasteText(noteEditor, 'a'.repeat(100001))
    await expect(note.getByText('The comment is too long.')).toBeVisible()
    await expect(note.getByRole('button', { name: 'Save comment' })).toBeDisabled()
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

async function boxOf(target: Locator) {
  const box = await target.boundingBox()

  if (!box) throw new Error('Target is not visible')

  return box
}

async function wholeBoxOf(target: Locator) {
  const box = await boxOf(target)

  return { x: Math.round(box.x), y: Math.round(box.y) }
}

test('PDF sticky notes distinguish clicks from drags and keep their dropped position after relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-note-drag-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await expect(page.locator('[data-page="1"] .textLayer span').first()).toBeVisible()
    await page.getByRole('radio', { name: 'Sticky note', exact: true }).click()
    let paper = await boxOf(page.locator('[data-page="1"]'))

    // Chromium reports clicks in whole pixels, so every coordinate here is whole at any page size.
    const placed = {
      x: Math.round(paper.x + paper.width * 0.7),
      y: Math.round(paper.y + paper.height * 0.1),
    }

    await page.mouse.click(placed.x, placed.y)
    await fillEditor(page.getByRole('textbox', { name: 'Comment', exact: true }), 'Move this note')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeHidden()
    let marker = page.getByRole('button', { name: 'Open sticky note: Move this note' })
    let popover = page.getByRole('dialog', { name: 'Edit note' })

    await marker.click()

    await expect(popover.getByRole('textbox', { name: 'Comment', exact: true })).toHaveText(
      'Move this note',
    )

    await expect(popover.getByRole('textbox', { name: 'Comment', exact: true })).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()
    let box = await wholeBoxOf(marker)

    await draw(page, { x: box.x + 13, y: box.y + 13 }, { x: box.x + 15, y: box.y + 14 })
    await expect(popover).toBeVisible()
    await expect(popover.getByRole('textbox', { name: 'Comment', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()

    box = await wholeBoxOf(marker)
    const start = { x: box.x + 7, y: box.y + 9 }
    const end = { x: start.x - 170, y: start.y + 90 }

    const expected = {
      x: (placed.x - 170 - paper.x) / paper.width,
      y: (placed.y + 90 - paper.y) / paper.height,
    }

    await draw(page, start, end)
    await expect(popover).toBeHidden()
    await expect(page.locator('.pdf-highlight')).toHaveCount(0)
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('')

    const storedPoint = () => {
      const rows = queryDb<{ mark: string }>(
        data,
        "SELECT mark FROM annotations WHERE json_extract(mark, '$.type') = 'note'",
      )

      expect(rows).toHaveLength(1)

      return JSON.parse(rows[0].mark).point
    }

    const verifyPoint = async (point: { x: number; y: number }) => {
      await expect
        .poll(async () => {
          const markerBox = await boxOf(marker)

          return {
            x: (markerBox.x + markerBox.width / 2 - paper.x) / paper.width,
            y: (markerBox.y + markerBox.height / 2 - paper.y) / paper.height,
          }
        })
        .toEqual({ x: expect.closeTo(point.x, 3), y: expect.closeTo(point.y, 3) })

      await expect
        .poll(() => storedPoint())
        .toEqual({ x: expect.closeTo(point.x, 3), y: expect.closeTo(point.y, 3) })

      expect(storedPoint().x).toBeGreaterThanOrEqual(0)
      expect(storedPoint().x).toBeLessThanOrEqual(1)
      expect(storedPoint().y).toBeGreaterThanOrEqual(0)
      expect(storedPoint().y).toBeLessThanOrEqual(1)
    }

    await verifyPoint(expected)

    await marker.click()
    await expect(popover).toBeVisible()
    box = await wholeBoxOf(marker)
    await draw(page, { x: box.x + 13, y: box.y + 13 }, { x: box.x + 43, y: box.y + 23 })
    await expect(popover).toBeHidden()
    await verifyPoint({ x: expected.x + 30 / paper.width, y: expected.y + 10 / paper.height })

    box = await wholeBoxOf(marker)
    await page.mouse.move(box.x + 13, box.y + 13)
    await page.mouse.down()

    await marker.evaluate(
      (element, at) => {
        for (const type of ['pointermove', 'pointerup'])
          element.dispatchEvent(
            new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: at.x, clientY: at.y }),
          )
      },
      { x: box.x - 17, y: box.y + 3 },
    )

    await page.mouse.up()
    await expect(popover).toBeHidden()
    await verifyPoint(expected)

    await marker.press('Enter')
    await expect(popover).toBeVisible()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeHidden()
    await verifyPoint(expected)
    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    const reopenedErrors = collectErrors(page)

    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    marker = page.getByRole('button', { name: 'Open sticky note: Move this note' })
    popover = page.getByRole('dialog', { name: 'Edit note' })
    await expect(marker).toBeVisible()
    paper = await boxOf(page.locator('[data-page="1"]'))
    await verifyPoint(expected)
    box = await wholeBoxOf(marker)

    const edge = { x: Math.round(paper.x) - 20, y: Math.round(paper.y) + 100 }

    await draw(page, { x: box.x + 13, y: box.y + 13 }, edge)
    await expect(popover).toBeHidden()
    await verifyPoint({ x: 0, y: (edge.y - paper.y) / paper.height })
    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('PDF ink passes text drags through and supports selection, comments and keyboard deletion', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-ink-select-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    const phrase = page
      .locator('[data-page="1"] .textLayer')
      .getByText('Pagina 1: El jardin de las palabras', { exact: true })

    const popover = page.getByRole('dialog', { name: 'Edit note' })
    const pen = page.getByRole('radio', { name: 'Pen', exact: true })
    const eraser = page.getByRole('radio', { name: 'Eraser', exact: true })

    await expect(phrase).toBeVisible()
    await expect(page.locator('[data-page="1"] canvas[data-rendered="true"]')).toBeVisible()
    await selectWithMouse(page, phrase)
    await popover.getByRole('radio', { name: 'Yellow', exact: true }).click()
    await expect(popover).toBeHidden()
    await expect(page.locator('.pdf-highlight')).toHaveCount(1)
    const text = await boxOf(phrase)
    const start = { x: text.x + 1, y: text.y + text.height / 2 }
    const end = { x: text.x + text.width * 0.55, y: start.y }
    const hit = { x: (start.x + end.x) / 2, y: start.y }

    await pen.click()
    await expect(page.locator('.pdf-ink').first()).toHaveAttribute('data-tool', 'pen')
    await draw(page, start, end)
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await pen.click()
    await expect(page.locator('.pdf-ink').first()).toHaveAttribute('data-tool', 'read')
    await page.mouse.move(hit.x, hit.y)
    await expect(phrase).toHaveCSS('cursor', 'pointer')
    await selectWithMouse(page, phrase)

    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
      'Pagina 1: El jardin de las palabras',
    )

    await expect(popover).toBeVisible()
    await expect(page.locator('.ink-selection')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()

    await page.mouse.click(hit.x, hit.y)
    await expect(popover).toBeVisible()
    await expect(page.locator('.ink-selection')).toHaveCount(1)
    await expect(page.locator('.pdf-scroll')).toBeFocused()
    await expect(popover.getByRole('button', { name: 'Delete', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()
    await expect(page.locator('.ink-selection')).toHaveCount(0)

    await page.mouse.click(hit.x, hit.y)
    const editor = popover.getByRole('textbox', { name: 'Comment', exact: true })

    await editor.click()
    await editor.pressSequentially('An ink comment!')
    await editor.press('Backspace')
    await expect(editor).toHaveText('An ink comment')
    await editor.press('Delete')
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await popover.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(popover).toBeHidden()
    await page.mouse.click(hit.x, hit.y)
    await expect(editor).toHaveText('An ink comment')
    await editor.click()
    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()
    await expect(page.locator('.ink-selection')).toHaveCount(0)

    await page.mouse.click(text.x + text.width * 0.85, start.y)
    await expect(editor).toHaveText('')
    await expect(editor).toBeFocused()
    await expect(page.locator('.ink-selection')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()
    await page.mouse.click(hit.x, hit.y)
    await expect(editor).toHaveText('An ink comment')
    const firstId = await page.locator('.ink-stroke').getAttribute('data-annotation-id')

    await page.keyboard.press('Delete')
    await expect(page.locator('.ink-stroke')).toHaveCount(0)
    await expect(popover).toBeHidden()
    expect(queryDb(data, 'SELECT id FROM annotations WHERE id = ?', firstId)).toHaveLength(0)

    await pen.click()
    await expect(page.locator('.pdf-ink').first()).toHaveAttribute('data-tool', 'pen')
    await draw(page, start, end)
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await expect(popover).toBeHidden()
    await expect(page.locator('.ink-selection')).toHaveCount(0)
    await pen.click()
    await expect(page.locator('.pdf-ink').first()).toHaveAttribute('data-tool', 'read')
    await page.mouse.click(hit.x, hit.y)
    await expect(page.locator('.pdf-scroll')).toBeFocused()
    const secondId = await page.locator('.ink-stroke').getAttribute('data-annotation-id')

    await page.keyboard.press('Backspace')
    await expect(page.locator('.ink-stroke')).toHaveCount(0)
    expect(queryDb(data, 'SELECT id FROM annotations WHERE id = ?', secondId)).toHaveLength(0)

    await pen.click()
    await expect(page.locator('.pdf-ink').first()).toHaveAttribute('data-tool', 'pen')
    await draw(page, start, end)
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await draw(page, start, end)
    await expect(page.locator('.ink-stroke')).toHaveCount(2)
    const topId = await page.locator('.ink-stroke').last().getAttribute('data-annotation-id')
    const bottomId = await page.locator('.ink-stroke').first().getAttribute('data-annotation-id')

    await pen.click()
    await expect(page.locator('.pdf-ink').first()).toHaveAttribute('data-tool', 'read')
    await page.mouse.click(hit.x, hit.y)
    await popover.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    expect(queryDb(data, 'SELECT id FROM annotations WHERE id = ?', topId)).toHaveLength(0)
    expect(queryDb(data, 'SELECT id FROM annotations WHERE id = ?', bottomId)).toHaveLength(1)
    await eraser.click()
    await page.mouse.click(hit.x, hit.y)
    await expect(page.locator('.ink-stroke')).toHaveCount(0)
    await expect(popover).toBeHidden()
    await expect(page.locator('.ink-selection')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

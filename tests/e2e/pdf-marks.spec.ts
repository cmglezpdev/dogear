import { test, expect, type Locator, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors, selectWithMouse } from './helpers'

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
    await expect(page.getByRole('dialog', { name: 'Editar nota' })).toBeVisible()

    await page
      .getByRole('dialog', { name: 'Editar nota' })
      .getByRole('radio', { name: 'Amarillo', exact: true })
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
    await page.getByRole('textbox', { name: 'Comentario' }).fill('Un comienzo para recordar')
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    await page.getByRole('button', { name: 'Aumentar zoom' }).click()
    await expect(page.locator('canvas[data-rendered=true]').first()).toBeVisible()
    await verifyCoverage()

    await page.getByRole('button', { name: 'Mostrar panel' }).click()
    const note = page.locator('.note-item').first()

    await expect(note).toContainText('Pagina 1: El jardin de las palabras')
    await expect(note).toContainText('Página 1')

    await expect(note.locator('.rich-text-content')).toHaveText('Un comienzo para recordar')

    await page.getByRole('spinbutton', { name: 'Ir a la página' }).fill('7')
    await page.getByRole('spinbutton', { name: 'Ir a la página' }).press('Enter')
    await expect(page.locator('[data-current-page="7"]')).toBeVisible()
    await note.getByRole('button', { name: /^Ir a/ }).click()
    await expect(page.locator('[data-current-page="1"]')).toBeVisible()
    await expect(page.locator('.pdf-highlight.mark-flash')).toBeVisible()

    const filter = page.getByRole('radiogroup', { name: 'Filtrar por color', exact: true })

    await filter.getByRole('radio', { name: 'Azul', exact: true }).click()
    await expect(page.locator('.note-item')).toHaveCount(0)
    await filter.getByRole('radio', { name: 'Todos', exact: true }).click()
    await expect(page.locator('.note-item')).toHaveCount(1)

    const noteColors = note.getByRole('radiogroup', { name: 'Color de la nota', exact: true })

    await noteColors.getByRole('radio', { name: 'Verde', exact: true }).click()

    await expect(noteColors.getByRole('radio', { name: 'Verde', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    await noteColors.getByRole('radio', { name: 'Verde', exact: true }).click()

    await expect(noteColors.getByRole('radio', { name: 'Verde', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    await note.getByRole('button', { name: 'Editar comentario' }).focus()

    await expect(
      noteColors.getByRole('radio', { name: 'Verde', exact: true }).locator('svg'),
    ).toBeVisible()

    await expect(
      noteColors.getByRole('radio', { name: 'Amarillo', exact: true }).locator('svg'),
    ).toHaveCount(0)

    await expect(page.locator('.pdf-highlight')).toHaveCSS('background-color', 'rgb(128, 188, 121)')
    await note.getByRole('button', { name: 'Editar comentario' }).click()
    await expect(note.getByRole('button', { name: 'Guardar comentario' })).toBeDisabled()

    await note.getByRole('textbox', { name: 'Comentario de la nota' }).fill('Revisión del jardín')

    await note.getByRole('button', { name: 'Guardar comentario' }).click()

    await expect(page.locator('body')).not.toContainText(
      /Idea clave|Importante|Ejemplo o dato|Para revisar|Significado/i,
    )

    await page.getByRole('button', { name: 'Ajustar al ancho' }).click()

    await page.getByRole('radio', { name: 'Nota adhesiva', exact: true }).click()
    const paper = await page.locator('[data-page="1"]').boundingBox()

    if (!paper) throw new Error('Página no visible')

    await page.mouse.click(paper.x + paper.width * 0.78, paper.y + paper.height * 0.36)
    await page.getByRole('textbox', { name: 'Comentario', exact: true }).fill('Volver a esta idea')
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(page.locator('.pdf-note-marker')).toHaveCount(1)
    await page.getByRole('button', { name: 'Abrir nota adhesiva: Volver a esta idea' }).click()

    await expect(page.getByRole('textbox', { name: 'Comentario', exact: true })).toHaveText(
      'Volver a esta idea',
    )

    await page.getByRole('button', { name: 'Cerrar', exact: true }).click()

    await page.getByRole('radio', { name: 'Lápiz', exact: true }).click()

    await page
      .getByRole('radiogroup', { name: 'Color de tinta', exact: true })
      .getByRole('radio', { name: 'Rojo', exact: true })
      .click()

    const inkPage = await page.locator('[data-page="1"]').boundingBox()

    if (!inkPage) throw new Error('Página no visible')

    const point = (x: number, y: number) => ({
      x: inkPage.x + inkPage.width * x,
      y: inkPage.y + inkPage.height * y,
    })

    await draw(page, point(0.2, 0.3), point(0.5, 0.35))
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await expect(page.locator('.ink-stroke')).toHaveAttribute('stroke', '#ee7773')
    await draw(page, point(0.25, 0.45), point(0.55, 0.45))
    await expect(page.locator('.ink-stroke')).toHaveCount(2)
    await page.getByRole('button', { name: 'Deshacer último trazo' }).click()
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await draw(page, point(0.25, 0.5), point(0.55, 0.55))
    await expect(page.locator('.ink-stroke')).toHaveCount(2)

    await page.getByRole('radio', { name: 'Borrador', exact: true }).click()
    const eraserPage = await page.locator('[data-page="1"]').boundingBox()

    if (!eraserPage) throw new Error('Página no visible')

    await draw(
      page,
      { x: eraserPage.x + eraserPage.width * 0.32, y: eraserPage.y + eraserPage.height * 0.28 },
      { x: eraserPage.x + eraserPage.width * 0.32, y: eraserPage.y + eraserPage.height * 0.38 },
    )

    await expect(page.locator('.ink-stroke')).toHaveCount(1)

    await page.getByRole('radio', { name: 'Borrador', exact: true }).click()
    await selectWithMouse(page, phrase)
    await expect(page.getByRole('dialog', { name: 'Editar nota' })).toBeVisible()
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
    await expect(page.locator('.note-item')).toHaveCount(3)

    await test.step('search notes by text and colour', async () => {
      const search = page.getByRole('searchbox', { name: 'Buscar en las notas' })
      const notesTab = page.getByRole('tab', { name: /^Notas/ })

      await expect(notesTab).toHaveText('Notas 3')
      await search.fill('REVISION')
      await expect(page.locator('.note-item')).toHaveCount(1)
      await expect(page.locator('.note-item')).toContainText('Revisión del jardín')
      await expect(notesTab).toHaveText('Notas 1')
      await filter.getByRole('radio', { name: 'Amarillo', exact: true }).click()
      await expect(page.locator('.note-item')).toHaveCount(0)
      await expect(notesTab).toHaveText('Notas 0')
      await expect(page.getByText('Ninguna nota coincide con la búsqueda.')).toBeVisible()
      await filter.getByRole('radio', { name: 'Verde', exact: true }).click()
      await expect(page.locator('.note-item')).toHaveCount(1)
      await filter.getByRole('radio', { name: 'Todos', exact: true }).click()
      await search.fill('inexistente')
      await expect(page.locator('.note-item')).toHaveCount(0)
      await expect(page.getByText('Ninguna nota coincide con la búsqueda.')).toBeVisible()
      await search.fill('')
      await expect(page.locator('.note-item')).toHaveCount(3)
      await expect(notesTab).toHaveText('Notas 3')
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

    await expect(page.getByRole('textbox', { name: 'Comentario' })).toHaveText(
      'Revisión del jardín',
    )

    await page.getByRole('button', { name: 'Cerrar', exact: true }).click()

    await expect(
      page.getByRole('button', { name: 'Abrir nota adhesiva: Volver a esta idea' }),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Biblioteca' }).click()

    await expect(page.getByRole('button', { name: /Un paseo entre páginas/ })).toContainText(
      '3 notas',
    )

    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    if (
      (await page.getByRole('button', { name: 'Mostrar panel' }).getAttribute('aria-expanded')) !==
      'true'
    )
      await page.getByRole('button', { name: 'Mostrar panel' }).click()

    await page
      .locator('.note-item')
      .filter({ hasText: 'Pagina 1: El jardin de las palabras' })
      .getByRole('button', { name: 'Eliminar nota' })
      .click()

    await expect(page.locator('.pdf-highlight')).toHaveCount(0)

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await expect(page.locator('.pdf-highlight')).toHaveCount(0)
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await expect(page.locator('.pdf-note-marker')).toHaveCount(1)

    await page.getByRole('button', { name: 'Mostrar panel' }).click()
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
    await page.getByRole('button', { name: 'Comentar', exact: true }).click()
    const editor = page.getByRole('textbox', { name: 'Comentario', exact: true })

    await expect(editor).toBeFocused()
    await editor.press('ControlOrMeta+b')
    await editor.pressSequentially('Una idea en negrita')
    const background = (name: string) =>
      page
        .getByRole('button', { name, exact: true })
        .evaluate((element) => getComputedStyle(element).backgroundColor)

    expect(await background('Negrita')).not.toBe(await background('Cursiva'))
    await editor.press('ControlOrMeta+b')
    await editor.press('Enter')
    await editor.pressSequentially('- un elemento')
    await editor.press('Enter')
    await editor.press('Enter')
    await page.getByRole('button', { name: 'Enlace', exact: true }).click()

    await page
      .getByRole('textbox', { name: 'Dirección del enlace' })
      .fill('https://example.com/lectura')

    await page.getByRole('textbox', { name: 'Dirección del enlace' }).press('Enter')
    await editor.pressSequentially('Lectura')
    await expect(editor.locator('strong')).toHaveText('Una idea en negrita')
    await expect(editor.locator('li')).toHaveText('un elemento')
    await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com/lectura')
    await expect(page.locator('[data-current-page="1"]')).toBeVisible()
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    await page.getByRole('button', { name: 'Mostrar panel' }).click()
    const note = page.locator('.note-item').first()

    await note.getByRole('button', { name: 'Editar comentario' }).click()
    const noteEditor = note.getByRole('textbox', { name: 'Comentario de la nota' })

    await noteEditor.press('ControlOrMeta+End')
    await noteEditor.press('ArrowRight')
    await noteEditor.press('Space')
    await expect(page.locator('[data-current-page="1"]')).toBeVisible()
    await note.getByRole('button', { name: 'Cancelar', exact: true }).click()
    await expect(note.locator('strong')).toHaveText('Una idea en negrita')
    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    const relaunchedErrors = collectErrors(page)

    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await page.getByRole('button', { name: 'Mostrar panel' }).click()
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

    await page.getByRole('button', { name: 'Biblioteca' }).click()
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    if (
      (await page.getByRole('button', { name: 'Mostrar panel' }).getAttribute('aria-expanded')) !==
      'true'
    )
      await page.getByRole('button', { name: 'Mostrar panel' }).click()

    await expect(page.locator('.note-item')).toHaveCount(2)
    await expect(page.locator('.note-item a[href^="javascript:"]')).toHaveCount(0)
    await expect(page.locator('.note-item').filter({ hasText: 'Nota adhesiva' })).toContainText('x')
    const appUrl = page.url()

    await app.evaluate(({ shell }) => {
      const opened: string[] = []

      Object.assign(globalThis, { opened })

      shell.openExternal = async (url) => {
        opened.push(url)
      }
    })

    const stickyNote = page.locator('.note-item').filter({ hasText: 'Nota adhesiva' })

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
    const popover = page.getByRole('dialog', { name: 'Editar nota' })

    await popover.getByRole('button', { name: 'Comentar', exact: true }).click()
    const editor = popover.getByRole('textbox', { name: 'Comentario', exact: true })

    // Clicking the label puts the caret back in the editor
    await expect(editor).toBeFocused()
    await popover.getByRole('button', { name: 'Cerrar', exact: true }).focus()
    await expect(editor).not.toBeFocused()
    await popover.locator('label').filter({ hasText: 'Comentario' }).click()
    await expect(editor).toBeFocused()

    // An address without a scheme becomes https
    await editor.pressSequentially('Lectura')
    await editor.press('ControlOrMeta+a')
    await popover.getByRole('button', { name: 'Enlace', exact: true }).click()
    const address = page.getByRole('textbox', { name: 'Dirección del enlace' })

    await address.fill('example.com')
    await address.press('Enter')
    await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com')

    // An address the schema refuses keeps the popover open and says why
    await editor.press('ControlOrMeta+a')
    await popover.getByRole('button', { name: 'Enlace', exact: true }).click()
    await address.fill('javascript:alert(1)')
    await address.press('Enter')
    await expect(page.getByText('Usa una dirección http, https o mailto.')).toBeVisible()
    await expect(address).toHaveAttribute('aria-invalid', 'true')

    // The refused address keeps the focus, so correcting it cannot type over the comment
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    )

    await expect(address).toBeFocused()
    await address.fill('https://example.com/otra')
    await expect(page.getByText('Usa una dirección http, https o mailto.')).toBeHidden()
    await expect(address).toHaveAttribute('aria-invalid', 'false')
    await address.press('Enter')
    await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com/otra')

    // A comment over the stored limit cannot be saved
    const save = popover.getByRole('button', { name: 'Guardar', exact: true })

    await editor.press('ControlOrMeta+a')
    await pasteText(editor, 'a'.repeat(100001))
    await expect(popover.getByText('El comentario es demasiado largo.')).toBeVisible()
    await expect(save).toBeDisabled()
    await editor.press('ControlOrMeta+a')
    await editor.pressSequentially('Comentario original')
    await expect(popover.getByText('El comentario es demasiado largo.')).toBeHidden()
    await save.click()

    // The notes panel applies the same limit, and a colour change leaves the draft alone
    await page.getByRole('button', { name: 'Mostrar panel' }).click()
    const note = page.locator('.note-item').first()

    await note.getByRole('button', { name: 'Editar comentario' }).click()
    const noteEditor = note.getByRole('textbox', { name: 'Comentario de la nota' })

    await noteEditor.press('ControlOrMeta+End')
    await noteEditor.pressSequentially(' borrador')
    await note.getByRole('radio', { name: 'Rojo', exact: true }).click()
    await expect(note.getByRole('radio', { name: 'Rojo', exact: true })).toBeChecked()
    await note.getByRole('button', { name: 'Cancelar', exact: true }).click()
    await expect(note).toContainText('Comentario original')
    await expect(note).not.toContainText('borrador')

    await note.getByRole('button', { name: 'Editar comentario' }).click()
    await noteEditor.press('ControlOrMeta+a')
    await pasteText(noteEditor, 'a'.repeat(100001))
    await expect(note.getByText('El comentario es demasiado largo.')).toBeVisible()
    await expect(note.getByRole('button', { name: 'Guardar comentario' })).toBeDisabled()
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

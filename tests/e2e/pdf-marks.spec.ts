import { test, expect, type Page } from '@playwright/test'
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

    await expect(note.getByRole('textbox', { name: 'Comentario de la nota' })).toHaveValue(
      'Un comienzo para recordar',
    )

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

    await note.getByRole('textbox', { name: 'Comentario de la nota' }).focus()

    await expect(noteColors.getByRole('radio', { name: 'Verde', exact: true })).not.toHaveCSS(
      'box-shadow',
      'none',
    )

    await expect(noteColors.getByRole('radio', { name: 'Amarillo', exact: true })).toHaveCSS(
      'box-shadow',
      'none',
    )

    await expect(page.locator('.pdf-highlight')).toHaveCSS('background-color', 'rgb(128, 188, 121)')
    await note.getByRole('textbox', { name: 'Comentario de la nota' }).fill('Comentario revisado')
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

    await expect(page.getByRole('textbox', { name: 'Comentario', exact: true })).toHaveValue(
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

    await expect(page.getByRole('textbox', { name: 'Comentario' })).toHaveValue(
      'Comentario revisado',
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

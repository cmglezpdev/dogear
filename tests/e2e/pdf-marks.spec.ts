import { test, expect } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors, selectWithMouse } from './helpers'
test('PDF highlights keep their quote, comment and geometry through zoom and relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-pdf-marks-'))
  let app = await launch(data)
  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)
    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    const phrase = page.locator('[data-page="1"] .textLayer').getByText('Pagina 1: El jardin de las palabras', { exact: true })
    await expect(phrase).toBeVisible()
    await selectWithMouse(page, phrase)
    await expect(page.getByRole('dialog', { name: 'Editar nota' })).toBeVisible()
    await page.getByRole('button', { name: 'Amarillo: Idea clave', exact: true }).click()
    await expect(page.locator('.pdf-highlight')).toHaveCount(1)
    const mark = page.locator('.pdf-highlight')
    const verifyCoverage = async (): Promise<void> => {
      const text = await phrase.evaluate(element => {
        const range = document.createRange(); range.selectNodeContents(element)
        const rect = range.getBoundingClientRect()
        return { x: rect.x, y: rect.y, width: rect.width }
      })
      const highlight = await mark.boundingBox()
      expect(text).not.toBeNull(); expect(highlight).not.toBeNull()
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
    expect(errors).toEqual([])
    await app.close(); app = await launch(data); page = await app.firstWindow()
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await expect(page.locator('.pdf-highlight')).toHaveCount(1)
    await page.locator('[data-page="1"] .textLayer').getByText('Pagina 1: El jardin de las palabras', { exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Comentario' })).toHaveValue('Un comienzo para recordar')
  } finally { await app.close(); await rm(data, { recursive: true, force: true }) }
})

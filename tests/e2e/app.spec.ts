import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtemp, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
test('imports through the native dialog into the private library', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-e2e-'))
  const source = join(data, 'source.pdf')
  await copyFile(resolve('tests/fixtures/walk.pdf'), source)
  const env: Record<string, string> = { DOGEAR_USER_DATA: data }
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') env[key] = value
  const app = await electron.launch({ args: ['.'], env })
  try {
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, source)
    const window = await app.firstWindow()
    await expect(window.getByRole('heading', { name: 'Tu biblioteca' })).toBeVisible()
    await window.getByRole('button', { name: 'Importar', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'Un paseo entre páginas' })).toBeVisible()
    await rm(source)
    await window.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await expect(window.locator('.textLayer').getByText('Pagina 1: El jardin de las palabras')).toBeVisible()
    await expect(window.locator('canvas[data-rendered=true]').first()).toBeVisible()
    expect(await window.locator('.pdf-page canvas').count()).toBeLessThan(8)
    await window.getByRole('spinbutton', { name: 'Ir a la página' }).fill('5')
    await window.getByRole('spinbutton', { name: 'Ir a la página' }).press('Enter')
    await expect(window.locator('[data-current-page="5"]')).toBeVisible()
    await expect(window.locator('[data-page="5"] .textLayer').getByText('Pagina 5: El jardin de las palabras')).toBeVisible()
    await window.screenshot({ path: 'tests/e2e/screenshots/pdf-reader.png' })
  } finally { await app.close(); await rm(data, { recursive: true, force: true }) }
})

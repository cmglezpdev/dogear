import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtemp, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
test('reads a copied EPUB with Foliate pagination and table of contents', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-epub-'))
  const source = join(data, 'source.epub')
  await copyFile(resolve('tests/fixtures/garden.epub'), source)
  const env: Record<string, string> = { DOGEAR_USER_DATA: data }
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') env[key] = value
  const app = await electron.launch({ args: ['.'], env })
  try {
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, source)
    const window = await app.firstWindow()
    window.on('console', message => { if (message.type() === 'error') console.error(message.text()) })
    window.on('pageerror', error => console.error(error))
    await window.getByRole('button', { name: 'Importar', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'El jardín de las palabras' })).toBeVisible()
    await rm(source)
    await window.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expect(window.getByRole('button', { name: 'Siguiente' })).toBeEnabled()
    await expect.poll(async () => {
      for (const frame of window.frames()) if (frame.url().startsWith('blob:') && await frame.getByRole('heading', { name: 'El umbral' }).isVisible()) return true
      return false
    }).toBe(true)
    await window.getByRole('button', { name: 'Mostrar panel' }).click()
    await window.getByRole('navigation', { name: 'Tabla de contenidos' }).getByRole('button', { name: 'El jardín', exact: true }).click()
    await expect.poll(async () => {
      for (const frame of window.frames()) if (frame.url().startsWith('blob:') && await frame.getByRole('heading', { name: 'El jardín', exact: true }).isVisible()) return true
      return false
    }).toBe(true)
    await expect(window.locator('.epub-content')).toHaveAttribute('data-cfi', /epubcfi/)
    await window.screenshot({ path: 'tests/e2e/screenshots/epub-reader.png' })
  } finally { await app.close(); await rm(data, { recursive: true, force: true }) }
})

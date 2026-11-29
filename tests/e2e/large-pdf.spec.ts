import { test, expect } from '@playwright/test'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, importThroughDialog, collectErrors } from './helpers'

test('a 500-page PDF keeps a bounded number of canvases while jumping and scrolling', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-large-'))
  const source = join(data, 'large.pdf')
  const pdf = await PDFDocument.create()

  pdf.setTitle('Quinientas páginas')
  const font = await pdf.embedFont(StandardFonts.Helvetica)

  for (let i = 1; i <= 500; i++) {
    const page = pdf.addPage([480, i % 2 ? 640 : 720])

    page.drawText(`Pagina ${i} de 500`, { x: 48, y: 520, font, size: 20 })
  }

  await writeFile(source, await pdf.save())

  const app = await launch(data)

  try {
    const window = await app.firstWindow()
    const errors = collectErrors(window)

    await importThroughDialog(app, source)
    await window.getByRole('button', { name: /Quinientas páginas/ }).click()
    await expect(window.locator('[data-page="1"] canvas[data-rendered=true]')).toBeVisible()
    expect(await window.locator('.pdf-page canvas').count()).toBeLessThan(10)

    await window.getByRole('spinbutton', { name: 'Ir a la página' }).fill('450')
    await window.getByRole('spinbutton', { name: 'Ir a la página' }).press('Enter')

    await expect(
      window.locator('[data-page="450"] .textLayer').getByText('Pagina 450 de 500'),
    ).toBeVisible()

    expect(await window.locator('.pdf-page canvas').count()).toBeLessThan(10)

    await window.locator('.pdf-scroll').evaluate((element) => {
      element.scrollTop += 2000
    })

    await expect
      .poll(async () =>
        Number(await window.locator('.pdf-scroll').getAttribute('data-current-page')),
      )
      .toBeGreaterThan(450)

    expect(await window.locator('.pdf-page canvas').count()).toBeLessThan(10)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

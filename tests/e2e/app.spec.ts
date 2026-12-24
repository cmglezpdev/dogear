import { test, expect } from '@playwright/test'
import { mkdtemp, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { bookCard, launch, importThroughDialog, collectErrors } from './helpers'

test('PDF import, selectable text, navigation, and progress survive source deletion and relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-pdf-'))
  const source = join(data, 'source.pdf')

  await copyFile(resolve('tests/fixtures/walk.pdf'), source)
  let app = await launch(data)

  try {
    let window = await app.firstWindow()
    const errors = collectErrors(window)

    await expect(window.getByRole('heading', { name: 'Your library' })).toBeVisible()

    await importThroughDialog(app, source)
    const card = bookCard(window, 'Un paseo entre páginas')

    await expect(card).toBeVisible()

    await rm(source)
    await card.click()

    await expect(
      window.locator('.textLayer').getByText('Pagina 1: El jardin de las palabras'),
    ).toBeVisible()

    await expect(window.locator('canvas[data-rendered=true]').first()).toBeVisible()

    const selected = await window
      .locator('.textLayer span')
      .first()
      .evaluate((element) => {
        const selection = globalThis.getSelection()
        const range = document.createRange()

        range.selectNodeContents(element)
        selection?.removeAllRanges()
        selection?.addRange(range)

        return selection?.toString()
      })

    expect(selected).toContain('Un paseo')
    expect(await window.locator('.pdf-page canvas').count()).toBeLessThan(8)

    await window.getByRole('spinbutton', { name: 'Go to page' }).fill('5')
    await window.getByRole('spinbutton', { name: 'Go to page' }).press('Enter')
    await expect(window.locator('[data-current-page="5"]')).toBeVisible()

    await expect(
      window.locator('[data-page="5"] .textLayer').getByText('Pagina 5: El jardin de las palabras'),
    ).toBeVisible()

    await window.locator('.pdf-scroll').focus()
    await window.keyboard.press('ArrowRight')
    await expect(window.locator('[data-current-page="6"]')).toBeVisible()
    await window.keyboard.press('ArrowLeft')
    await expect(window.locator('[data-current-page="5"]')).toBeVisible()

    await window.getByRole('button', { name: 'Zoom in' }).click()
    await window.getByRole('button', { name: 'Fit to width' }).click()
    await window.screenshot({ path: 'tests/e2e/screenshots/pdf-reader.png' })

    expect(errors).toEqual([])
    await app.close()
    app = await launch(data)
    window = await app.firstWindow()
    const reopenedErrors = collectErrors(window)

    const reopenedCard = bookCard(window, 'Un paseo entre páginas')

    await expect(reopenedCard).toContainText('57% read')
    await expect(reopenedCard.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '57%')

    await reopenedCard.click()
    await expect(window.locator('[data-current-page="5"]')).toBeVisible()

    await expect(
      window.locator('[data-page="5"] .textLayer').getByText('Pagina 5: El jardin de las palabras'),
    ).toBeVisible()

    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

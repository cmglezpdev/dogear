import { test, expect } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors, selectWithMouse } from './helpers'

test('PDF text follows the live page while drawing waits, and focused controls keep page shortcuts', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-zoom-content-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()

    const first = page.locator('[data-page="1"]')
    const canvas = first.locator('canvas')
    const percent = page.locator('.reader-toolbar').getByText(/^\d+%$/)

    await expect(canvas).toHaveAttribute('data-rendered', 'true')

    const fit = await percent.innerText()

    const before = await first.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const text = element.querySelector('.textLayer span')!.getBoundingClientRect()

      return {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        textX: (text.x - box.x) / box.width,
        textY: (text.y - box.y) / box.height,
        textWidth: text.width / box.width,
        bitmap: element.querySelector('canvas')!.width,
      }
    })

    // Near the top of the page, so it stays inside the small window of the CI screen (1024×642).
    await page.mouse.move(before.x + before.width * 0.3, before.y + before.height * 0.2)
    await page.keyboard.down('Control')

    // Read the first live layout commit, before the delayed redraw can replace its text.
    const sample = await first.evaluateHandle((element) => ({
      result: new Promise<{
        width: number
        textX: number
        textY: number
        textWidth: number
        bitmap: number
      }>((resolve) => {
        const observer = new MutationObserver(() => {
          const box = element.getBoundingClientRect()
          const text = element.querySelector('.textLayer span')!.getBoundingClientRect()

          observer.disconnect()

          resolve({
            width: box.width,
            textX: (text.x - box.x) / box.width,
            textY: (text.y - box.y) / box.height,
            textWidth: text.width / box.width,
            bitmap: element.querySelector('canvas')!.width,
          })
        })

        observer.observe(element.parentElement!, { attributes: true, attributeFilter: ['style'] })
      }),
    }))

    await page.mouse.wheel(0, -10)
    const live = await sample.evaluate(({ result }) => result)

    await page.keyboard.up('Control')
    expect(live.width).toBeGreaterThan(before.width)
    expect(live.bitmap).toBe(before.bitmap)
    expect(live.textX).toBeCloseTo(before.textX, 3)
    expect(live.textY).toBeCloseTo(before.textY, 3)
    expect(live.textWidth).toBeCloseTo(before.textWidth, 3)

    const sharp = () =>
      expect
        .poll(() =>
          canvas.evaluate((element: HTMLCanvasElement) =>
            element.dataset.rendered === 'true'
              ? Math.abs(
                  element.width / Math.min(devicePixelRatio || 1, 2) -
                    element.getBoundingClientRect().width,
                )
              : Infinity,
          ),
        )
        .toBeLessThan(2)

    await sharp()

    await page.getByRole('button', { name: 'Library', exact: true }).focus()
    await page.keyboard.press('ControlOrMeta+0')
    await expect(percent).toHaveText(fit)
    await page.getByRole('button', { name: 'Zoom in', exact: true }).focus()
    await page.keyboard.press('ControlOrMeta+=')
    await expect(percent).not.toHaveText(fit)
    await page.keyboard.press('ControlOrMeta+-')
    await expect(percent).toHaveText(fit)
    await page.getByRole('spinbutton', { name: 'Go to page' }).focus()
    await page.keyboard.press('Control+=')
    await expect(percent).not.toHaveText(fit)

    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.getZoomFactor(),
      ),
    ).toBe(1)

    await sharp()

    await selectWithMouse(
      page,
      first.locator('.textLayer').getByText('Pagina 1: El jardin de las palabras', { exact: true }),
    )

    await expect
      .poll(() => page.evaluate(() => getSelection()?.toString()))
      .toBe('Pagina 1: El jardin de las palabras')

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

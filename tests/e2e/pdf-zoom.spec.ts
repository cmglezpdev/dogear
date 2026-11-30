import { test, expect, type Locator, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors } from './helpers'

const percent = async (page: Page): Promise<number> =>
  Number(
    (
      await page
        .locator('.reader-toolbar')
        .getByText(/^\d+%$/)
        .innerText()
    ).replace('%', ''),
  )

// Where a fixed point of the page (a fraction of its box) sits on screen.
async function pointOf(target: Locator, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox()

  if (!box) throw new Error('The page is not on screen.')

  return { x: box.x + box.width * x, y: box.y + box.height * y }
}

// Chromium delivers a trackpad pinch as wheel events with ctrlKey set.
async function pinch(page: Page, deltas: number[]): Promise<void> {
  await page.keyboard.down('Control')

  for (const delta of deltas) await page.mouse.wheel(0, delta)

  await page.keyboard.up('Control')
}

test('a trackpad pinch zooms the PDF around the pointer and the shortcuts zoom it too', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-zoom-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()

    const first = page.locator('[data-page="1"]')

    await expect(first.locator('canvas')).toHaveAttribute('data-rendered', 'true')

    const fit = await percent(page)
    // Near the top of the page, so it stays inside the small window of the CI screen (1024×642).
    const pointer = await pointOf(first, 0.3, 0.2)

    // Pinch out: the content grows and the point under the pointer stays under it.
    await page.mouse.move(pointer.x, pointer.y)
    await pinch(page, [-10, -10, -10, -10, -10])

    await expect.poll(() => percent(page)).toBeGreaterThan(fit)
    await expect(first.locator('canvas')).toHaveAttribute('data-rendered', 'true')

    const zoomedIn = await pointOf(first, 0.3, 0.2)

    expect(Math.abs(zoomedIn.x - pointer.x)).toBeLessThan(3)
    expect(Math.abs(zoomedIn.y - pointer.y)).toBeLessThan(3)

    // The page is drawn again at the final scale, so it is sharp and its text can be selected.
    const fitWidth = (await first.boundingBox())!.width / ((await percent(page)) / fit)

    await expect
      .poll(() =>
        first.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
          const drawn = canvas.width / Math.min(window.devicePixelRatio || 1, 2)

          return Math.abs(drawn - canvas.getBoundingClientRect().width)
        }),
      )
      .toBeLessThan(2)

    expect((await first.boundingBox())!.width).toBeGreaterThan(fitWidth)

    await expect(
      first.locator('.textLayer').getByText('Pagina 1: El jardin de las palabras', { exact: true }),
    ).toBeVisible()

    // Pinch in: the content shrinks below where it started.
    await pinch(page, [10, 10, 10, 10, 10, 10, 10, 10, 10, 10])
    await expect.poll(() => percent(page)).toBeLessThan(fit)

    // Cmd or Ctrl with 0, + and -.
    await page.keyboard.press('ControlOrMeta+0')
    await expect.poll(() => percent(page)).toBe(fit)
    await page.keyboard.press('ControlOrMeta+=')
    await expect.poll(() => percent(page)).toBeGreaterThan(fit)
    await page.keyboard.press('ControlOrMeta+-')
    await page.keyboard.press('ControlOrMeta+-')
    await expect.poll(() => percent(page)).toBeLessThan(fit)

    // A plain scroll still scrolls and does not zoom.
    const before = await percent(page)

    await page.mouse.wheel(0, 400)

    await expect
      .poll(() => page.locator('.pdf-scroll').evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0)

    expect(await percent(page)).toBe(before)

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

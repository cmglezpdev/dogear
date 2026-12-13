import { test, expect, type Locator, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { colorValues } from '@shared/annotationLook'
import {
  blendHighlight,
  hexToRgb,
  highlightStyle,
  readingThemes,
  type ResolvedReadingTheme,
  type Rgb,
} from '@/readers/themes'
import {
  launch,
  collectErrors,
  importThroughDialog,
  expectEpubHeading,
  selectEpubHeading,
  selectWithMouse,
} from './helpers'

type Box = { x: number; y: number; width: number; height: number }

const themes: [string, ResolvedReadingTheme][] = [
  ['Light', 'light'],
  ['Sepia', 'sepia'],
  ['Dark', 'dark'],
  ['High contrast', 'contrast'],
]

async function chooseTheme(page: Page, name: string): Promise<void> {
  const popover = page.getByRole('dialog', { name: 'Appearance settings' })

  await page.getByRole('button', { name: 'Appearance' }).click()

  await popover
    .getByRole('radiogroup', { name: 'Reading theme' })
    .getByRole('radio', { name })
    .click()

  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
}

// The RGB pixels of a region as the user sees it.
async function pixelsOf(page: Page, region: Box): Promise<Rgb[]> {
  const png = await page.screenshot({ clip: region, scale: 'css' })

  const flat = await page.evaluate(async (data) => {
    const image = new Image()

    image.src = `data:image/png;base64,${data}`
    await image.decode()

    const canvas = document.createElement('canvas')

    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')

    if (!context) throw new Error('No canvas.')

    context.drawImage(image, 0, 0)

    return Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data)
  }, png.toString('base64'))

  const pixels: Rgb[] = []

  for (let i = 0; i < flat.length; i += 4) pixels.push([flat[i], flat[i + 1], flat[i + 2]])

  return pixels
}

const distance = (a: Rgb, b: Rgb): number =>
  a.reduce((sum, channel, i) => sum + Math.abs(channel - b[i]), 0)

// The colour most of the highlighted paper has: the most common colour of the region that is not
// the plain backdrop. The glyphs under a mark cover far fewer pixels than the paper around them.
async function markedPaper(page: Page, region: Box, backdrop: Rgb): Promise<Rgb | null> {
  const counts = new Map<string, number>()

  for (const pixel of await pixelsOf(page, region))
    if (distance(pixel, backdrop) > 12)
      counts.set(pixel.join(','), (counts.get(pixel.join(',')) ?? 0) + 1)

  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1])

  return top ? (top[0].split(',').map(Number) as unknown as Rgb) : null
}

// The drawn highlight is the sRGB blend maths of themes.ts, up to the display's colour space, and it
// is nearer to it than to the blend a wrong mode would give.
function expectBlend(actual: Rgb | null, backdrop: Rgb, theme: ResolvedReadingTheme): void {
  expect(actual, `${theme} highlight is drawn`).not.toBeNull()

  if (!actual) return

  const style = highlightStyle(theme)
  const yellow = hexToRgb(colorValues.yellow)
  const expected = blendHighlight(backdrop, yellow, style)
  const wrongBlend = style.blend === 'screen' ? 'multiply' : 'screen'
  const wrong = blendHighlight(backdrop, yellow, { ...style, blend: wrongBlend })
  const message = `${theme}: drew ${actual}, expected about ${expected.map(Math.round)}`

  expect(distance(actual, expected), message).toBeLessThan(distance(actual, wrong))
  expect(distance(actual, expected), message).toBeLessThan(40)
  expect(distance(actual, backdrop), `${theme} highlight stands out`).toBeGreaterThan(12)
}

// How many pixels of the region carry a clear colour. Paper and text on every theme are near grey.
async function countTinted(page: Page, region: Box): Promise<number> {
  return (await pixelsOf(page, region)).filter(
    (pixel) => Math.max(...pixel) - Math.min(...pixel) > 40,
  ).length
}

async function box(target: Locator): Promise<Box> {
  const found = await target.boundingBox()

  if (!found) throw new Error('Not visible.')

  return found
}

test('PDF marks stay visible and legible on every reading theme', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-pdf-marks-'))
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

    await page
      .getByRole('dialog', { name: 'Edit note' })
      .getByRole('radio', { name: 'Yellow', exact: true })
      .click()

    await expect(page.locator('.pdf-highlight')).toHaveCount(1)

    // A sticky note and a red ink stroke on the same page.
    await page.getByRole('radio', { name: 'Sticky note', exact: true }).click()
    const paper = await box(page.locator('[data-page="1"]'))

    await page.mouse.click(paper.x + paper.width * 0.78, paper.y + paper.height * 0.2)
    await page.getByRole('textbox', { name: 'Comment', exact: true }).fill('Volver a esta idea')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.pdf-note-marker')).toHaveCount(1)
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeHidden()

    await page.getByRole('radio', { name: 'Pen', exact: true }).click()
    await expect(page.locator('.pdf-ink.ink-active').first()).toBeAttached()

    await page
      .getByRole('radiogroup', { name: 'Ink color', exact: true })
      .getByRole('radio', { name: 'Red', exact: true })
      .click()

    await page.mouse.move(paper.x + paper.width * 0.5, paper.y + paper.height * 0.3)
    await page.mouse.down()
    await page.mouse.move(paper.x + paper.width * 0.8, paper.y + paper.height * 0.34, { steps: 20 })
    await page.mouse.up()
    await expect(page.locator('.ink-stroke')).toHaveCount(1)
    await page.getByRole('radio', { name: 'Pen', exact: true }).click()

    for (const [name, theme] of themes) {
      await chooseTheme(page, name)

      const style = highlightStyle(theme)

      await expect(page.locator('.pdf-highlight')).toHaveCSS('mix-blend-mode', style.blend)
      await expect(page.locator('.pdf-highlight')).toHaveCSS('opacity', String(style.opacity))

      await expect
        .poll(() => page.locator('[data-page="1"] canvas').getAttribute('data-rendered'))
        .toBe('true')

      // Light draws the page as the PDF made it, white. The others use the theme's paper.
      const paperColor =
        theme === 'light' ? ([255, 255, 255] as const) : hexToRgb(readingThemes[theme].background)

      const mark = await box(page.locator('.pdf-highlight'))

      await expect
        .poll(async () => {
          expectBlend(await markedPaper(page, mark, paperColor), paperColor, theme)

          return true
        })
        .toBe(true)

      // The ink stroke and the sticky note stay visible against the page.
      await expect
        .poll(async () => countTinted(page, await box(page.locator('.ink-stroke'))))
        .toBeGreaterThan(20)

      await expect
        .poll(async () => countTinted(page, await box(page.locator('.pdf-note-marker'))))
        .toBeGreaterThan(100)

      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.screenshot({ path: `tests/e2e/screenshots/pdf-marks-${theme}.png` })
    }

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('EPUB highlights stay legible on every reading theme', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-epub-marks-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/garden.epub'))
    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expectEpubHeading(page, 'El umbral')

    await selectEpubHeading(page)

    await page
      .getByRole('dialog', { name: 'Edit note' })
      .getByRole('radio', { name: 'Yellow', exact: true })
      .click()

    for (const [name, theme] of themes) {
      await chooseTheme(page, name)

      const style = highlightStyle(theme)

      await expect
        .poll(() =>
          page.locator('foliate-view').evaluate((element) => ({
            opacity: element.style.getPropertyValue('--overlayer-highlight-opacity'),
            blend: element.style.getPropertyValue('--overlayer-highlight-blend-mode'),
          })),
        )
        .toEqual({ opacity: String(style.opacity), blend: style.blend })

      const backdrop = hexToRgb(readingThemes[theme].background)

      // Find the heading wherever Foliate has put its frame, then look at what is drawn there.
      await expect
        .poll(async () => {
          for (const frame of page.frames()) {
            const heading = frame.getByRole('heading', { name: 'El umbral', exact: true })

            if (!(await heading.isVisible().catch(() => false))) continue

            const region = await box(heading).catch(() => null)

            // Foliate replaces its section frames while it paginates.
            if (!region) continue

            expectBlend(await markedPaper(page, region, backdrop), backdrop, theme)

            return true
          }

          return false
        })
        .toBe(true)

      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.screenshot({ path: `tests/e2e/screenshots/epub-marks-${theme}.png` })
    }

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

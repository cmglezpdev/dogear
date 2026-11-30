import { test, expect, type Locator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { mkdtemp, rm, copyFile, writeFile } from 'node:fs/promises'
import { crc32, deflateSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  launch,
  collectErrors,
  queryDb,
  useAppColorScheme,
  importThroughDialog,
  expectEpubHeading,
  selectWithMouse,
} from './helpers'

const prefersDark = (page: Page): Promise<boolean> =>
  page.evaluate(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

const chooseAppTheme = async (page: Page, name: 'System' | 'Light' | 'Dark'): Promise<void> => {
  const popover = page.getByRole('dialog', { name: 'Appearance settings' })

  if (!(await popover.isVisible())) await page.getByRole('button', { name: 'Appearance' }).click()

  await popover.getByRole('radiogroup', { name: 'App theme' }).getByRole('radio', { name }).click()
}

test('the app theme overrides the system setting and survives a relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await useAppColorScheme(page)

    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()

    await chooseAppTheme(page, 'Dark')
    await expect.poll(() => prefersDark(page)).toBe(true)

    await expect
      .poll(() => page.locator('.topbar').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe('rgb(36, 39, 32)')

    await expect(
      page
        .getByRole('dialog', { name: 'Appearance settings' })
        .getByRole('radio', { name: 'Dark' }),
    ).toBeChecked()

    await page.screenshot({ path: 'tests/e2e/screenshots/appearance-app-dark.png' })

    // Rapid repeats converge on one stored row.
    await chooseAppTheme(page, 'Dark')
    expect(queryDb<{ value: string }>(data, 'SELECT value FROM settings')).toHaveLength(1)

    expect(
      JSON.parse(queryDb<{ value: string }>(data, 'SELECT value FROM settings')[0].value),
    ).toMatchObject({
      appTheme: 'dark',
    })

    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    const reopenedErrors = collectErrors(page)

    await useAppColorScheme(page)

    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()
    expect(await prefersDark(page)).toBe(true)

    await chooseAppTheme(page, 'Light')
    await expect.poll(() => prefersDark(page)).toBe(false)

    await expect
      .poll(() => page.locator('.topbar').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe('rgb(255, 254, 250)')

    await page.screenshot({ path: 'tests/e2e/screenshots/appearance-app-light.png' })
    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

type ReadingThemeName = 'Auto' | 'Light' | 'Sepia' | 'Dark' | 'High contrast'

const openAppearance = async (page: Page): Promise<Locator> => {
  const popover = page.getByRole('dialog', { name: 'Appearance settings' })

  if (!(await popover.isVisible())) await page.getByRole('button', { name: 'Appearance' }).click()

  return popover
}

const chooseReadingTheme = async (page: Page, name: ReadingThemeName): Promise<void> => {
  const popover = await openAppearance(page)

  await popover
    .getByRole('radiogroup', { name: 'Reading theme' })
    .getByRole('radio', { name })
    .click()

  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
}

// Foliate keeps its sections in blob: frames inside closed shadow roots, and replaces them while paginating.
async function epubDocument(
  page: Page,
): Promise<{ background: string; fontSize: string; color: string }> {
  for (const frame of page.frames()) {
    if (!frame.url().startsWith('blob:')) continue

    const style = await frame
      .evaluate(() => ({
        background: getComputedStyle(document.documentElement).backgroundColor,
        color: getComputedStyle(document.documentElement).color,
        fontSize: getComputedStyle(document.body).fontSize,
        text: document.body.innerText.trim().length,
      }))
      .catch(() => null)

    if (style?.text) return style
  }

  throw new Error('The EPUB section is not loaded.')
}

test('an EPUB takes its reading theme and typography in place and keeps them after a relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-epub-'))
  const source = join(data, 'source.epub')

  await copyFile(resolve('tests/fixtures/garden.epub'), source)
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, source)
    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()
    await expectEpubHeading(page, 'El umbral')

    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

    const location = await page.locator('.epub-content').getAttribute('data-cfi')

    expect(location).toMatch(/^epubcfi/)

    // Defaults reproduce the previous look.
    await chooseReadingTheme(page, 'Light')

    await expect
      .poll(() => epubDocument(page))
      .toMatchObject({ background: 'rgb(248, 247, 243)', fontSize: '19px' })

    // Sepia and a larger font restyle the open book. The Foliate view is the same element throughout.
    await page.locator('foliate-view').evaluate((element) => {
      ;(window as unknown as { __view: Element }).__view = element
    })

    await chooseReadingTheme(page, 'Sepia')

    await expect
      .poll(() => epubDocument(page))
      .toMatchObject({ background: 'rgb(244, 236, 216)', color: 'rgb(67, 52, 34)' })

    const popover = await openAppearance(page)

    for (let i = 0; i < 3; i++)
      await popover.getByRole('button', { name: 'Increase font size' }).click()

    await expect(popover.getByText('22 px')).toBeVisible()

    await expect
      .poll(() => epubDocument(page))
      .toMatchObject({ fontSize: '22px', background: 'rgb(244, 236, 216)' })

    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()

    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __view: Element }).__view ===
          document.querySelector('foliate-view'),
      ),
    ).toBe(true)

    // The reader is still at the same place. A larger font shortens the visible range, so its end
    // moves but its start does not.
    const start = (cfi: string | null): string => (cfi ?? '').split(',').slice(0, 2).join(',')

    await expect
      .poll(async () => start(await page.locator('.epub-content').getAttribute('data-cfi')))
      .toBe(start(location))

    const restyled = await page.locator('.epub-content').getAttribute('data-cfi')

    await expect
      .poll(() => queryDb<{ value: string }>(data, 'SELECT value FROM settings')[0]?.value)
      .toContain('"readingTheme":"sepia"')

    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    const reopenedErrors = collectErrors(page)

    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

    await expect
      .poll(() => epubDocument(page))
      .toMatchObject({ background: 'rgb(244, 236, 216)', fontSize: '22px' })

    await expect(page.locator('.epub-content')).toHaveAttribute('data-cfi', restyled ?? '')

    // One screenshot per reading theme.
    const themes: [ReadingThemeName, string][] = [
      ['Light', 'light'],
      ['Sepia', 'sepia'],
      ['Dark', 'dark'],
      ['High contrast', 'contrast'],
    ]

    for (const [name, file] of themes) {
      await chooseReadingTheme(page, name)
      await expect.poll(() => epubDocument(page).then((style) => style.background)).not.toBe('')
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.waitForTimeout(300)
      await page.screenshot({ path: `tests/e2e/screenshots/epub-theme-${file}.png` })
    }

    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

// The first pixel of a PDF page's canvas, where the page is blank paper.
const paperPixel = (page: Page): Promise<number[]> =>
  page.locator('[data-page="1"] canvas').evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Not a canvas.')

    return Array.from(canvas.getContext('2d')?.getImageData(4, 4, 1, 1).data ?? [])
  })

const brightness = ([r, g, b]: number[]): number => (r + g + b) / 3

test('a PDF recolours its pages with the reading theme and keeps its text selectable', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-pdf-'))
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

    // Light draws the page as the PDF made it.
    await chooseReadingTheme(page, 'Light')
    await expect.poll(async () => brightness(await paperPixel(page))).toBeGreaterThan(240)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.screenshot({ path: 'tests/e2e/screenshots/pdf-theme-light.png' })

    await chooseReadingTheme(page, 'Dark')
    await expect.poll(async () => brightness(await paperPixel(page))).toBeLessThan(60)
    await expect(phrase).toBeVisible()
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.screenshot({ path: 'tests/e2e/screenshots/pdf-theme-dark.png' })

    await chooseReadingTheme(page, 'Sepia')
    await expect.poll(() => paperPixel(page)).toEqual([244, 236, 216, 255])
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.screenshot({ path: 'tests/e2e/screenshots/pdf-theme-sepia.png' })

    await chooseReadingTheme(page, 'High contrast')
    await expect.poll(async () => brightness(await paperPixel(page))).toBeLessThan(10)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.screenshot({ path: 'tests/e2e/screenshots/pdf-theme-contrast.png' })

    // The text layer still selects.
    await selectWithMouse(page, phrase)
    await expect(page.getByRole('dialog', { name: 'Edit note' })).toBeVisible()
    await page.keyboard.press('Escape')

    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await expect.poll(async () => brightness(await paperPixel(page))).toBeLessThan(10)

    // Back to Light restores the paper.
    await chooseReadingTheme(page, 'Light')
    await expect.poll(async () => brightness(await paperPixel(page))).toBeGreaterThan(240)
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

// A PNG of one solid colour, small enough to build here without an image fixture.
function solidPng(size: number, [r, g, b]: [number, number, number]): Uint8Array {
  const chunk = (type: string, body: Buffer): Buffer => {
    const data = Buffer.concat([Buffer.from(type), body])
    const frame = Buffer.alloc(8)

    frame.writeUInt32BE(body.length, 0)
    frame.writeUInt32BE(crc32(data), 4)

    return Buffer.concat([frame.subarray(0, 4), data, frame.subarray(4)])
  }

  const header = Buffer.alloc(13)

  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 2, 0, 0, 0], 8)

  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill([r, g, b]).flat())])

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array<Buffer>(size).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('a dark reading theme recolours the paper of a PDF and leaves its images alone', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-image-'))
  const source = join(data, 'image.pdf')
  const pdf = await PDFDocument.create()
  const red: [number, number, number] = [200, 30, 30]

  pdf.setTitle('Una imagen')

  // The image covers the middle of the page and leaves paper around it.
  pdf
    .addPage([400, 400])
    .drawImage(await pdf.embedPng(solidPng(8, red)), { x: 100, y: 100, width: 200, height: 200 })

  await writeFile(source, await pdf.save())

  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, source)
    await page.getByRole('button', { name: /Una imagen/ }).click()
    await expect(page.locator('[data-page="1"] canvas[data-rendered=true]')).toBeVisible()

    const imagePixel = (): Promise<number[]> =>
      page.locator('[data-page="1"] canvas').evaluate((canvas) => {
        if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Not a canvas.')

        const context = canvas.getContext('2d')

        return Array.from(
          context?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data ?? [],
        )
      })

    await chooseReadingTheme(page, 'Light')
    await expect.poll(imagePixel).toEqual([...red, 255])

    await chooseReadingTheme(page, 'Dark')
    await expect.poll(async () => brightness(await paperPixel(page))).toBeLessThan(60)
    expect(await imagePixel()).toEqual([...red, 255])

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.screenshot({ path: 'tests/e2e/screenshots/pdf-theme-dark-image.png' })

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

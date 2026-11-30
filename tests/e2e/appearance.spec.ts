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
  elementRgb,
  tokenRgb,
  rgbDistance,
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
      .poll(async () =>
        rgbDistance(await elementRgb(page.locator('.topbar'), 'backgroundColor'), [36, 39, 32]),
      )
      .toBeLessThanOrEqual(2)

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
      .poll(async () =>
        rgbDistance(await elementRgb(page.locator('.topbar'), 'backgroundColor'), [255, 254, 250]),
      )
      .toBeLessThanOrEqual(2)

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

    // The reader is still at the same place: the text that started the page is still on the page.
    // A larger font lays the pages out again, so the page may now start a little earlier and end
    // earlier, but its range still holds the old start.
    const range = (cfi: string | null): number[][] =>
      (cfi ?? '')
        .split(',')
        .slice(1)
        .map((part) => (part.match(/\d+/g) ?? []).map(Number))

    const before = (a: number[], b: number[]): boolean => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i]

      return a.length <= b.length
    }

    const [anchor] = range(location)

    await expect
      .poll(async () => {
        const [from, to] = range(await page.locator('.epub-content').getAttribute('data-cfi'))

        return from !== undefined && to !== undefined && before(from, anchor) && before(anchor, to)
      })
      .toBe(true)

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

type AppColourName =
  'Olive' | 'Graphite' | 'Rose' | 'Amber' | 'Emerald' | 'Cyan' | 'Blue' | 'Violet'

const appColours: AppColourName[] = [
  'Olive',
  'Graphite',
  'Rose',
  'Amber',
  'Emerald',
  'Cyan',
  'Blue',
  'Violet',
]

const chooseAppColour = async (page: Page, name: AppColourName): Promise<void> => {
  const popover = await openAppearance(page)

  await popover.getByRole('radiogroup', { name: 'Color' }).getByRole('radio', { name }).click()
  await expect(page.locator('html')).toHaveAttribute('data-color', name.toLowerCase())
}

const closeAppearance = async (page: Page): Promise<void> => {
  const popover = page.getByRole('dialog', { name: 'Appearance settings' })

  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
}

// How far a colour is from grey, which tells a tinted token from a neutral one.
const spread = ([r, g, b]: number[]): number => Math.max(r, g, b) - Math.min(r, g, b)

test('an app colour retints the app in light and in dark and is already there at first paint after a relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-colour-'))
  const garden = join(data, 'garden.epub')

  await copyFile(resolve('tests/fixtures/garden.epub'), garden)
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await useAppColorScheme(page)

    // A library with a book that has progress, so the accents show.
    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await expect(page.locator('.book-card')).toHaveCount(1)
    await importThroughDialog(app, garden)
    await expect(page.locator('.book-card')).toHaveCount(2)
    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()
    await page.getByRole('button', { name: 'Library' }).click()
    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()

    // The original look is the default.
    await expect(page.locator('html')).toHaveAttribute('data-color', 'olive')

    for (const scheme of ['Light', 'Dark'] as const) {
      await chooseAppTheme(page, scheme)

      const tokens: Record<string, Record<string, number[]>> = {}

      for (const name of appColours) {
        await chooseAppColour(page, name)

        tokens[name] = {
          primary: await tokenRgb(page, '--primary'),
          background: await tokenRgb(page, '--background'),
          progress: await tokenRgb(page, '--progress'),
        }

        // The body paints the background token of the chosen colour.
        expect(
          rgbDistance(
            await elementRgb(page.locator('body'), 'backgroundColor'),
            tokens[name].background,
          ),
          `${scheme} ${name} body`,
        ).toBeLessThanOrEqual(1)

        if (name === 'Rose') {
          await page.screenshot({
            path: `tests/e2e/screenshots/appearance-colors-${scheme.toLowerCase()}.png`,
          })
        }

        await closeAppearance(page)

        // Let the progress bar finish its colour transition.
        await page.waitForTimeout(400)

        await page.screenshot({
          path: `tests/e2e/screenshots/library-${name.toLowerCase()}-${scheme.toLowerCase()}.png`,
        })
      }

      // Olive keeps the original colours.
      const original =
        scheme === 'Light'
          ? { primary: [51, 55, 46], background: [248, 247, 243] }
          : { primary: [227, 229, 219], background: [32, 34, 30] }

      expect(
        rgbDistance(tokens.Olive.primary, original.primary),
        `${scheme} olive primary`,
      ).toBeLessThanOrEqual(2)

      expect(
        rgbDistance(tokens.Olive.background, original.background),
        `${scheme} olive background`,
      ).toBeLessThanOrEqual(2)

      // Graphite has no tint, and its dark surfaces are the blackest.
      expect(spread(tokens.Graphite.primary)).toBe(0)
      expect(spread(tokens.Graphite.background)).toBe(0)
      expect(spread(tokens.Graphite.progress)).toBe(0)

      if (scheme === 'Dark')
        expect(tokens.Graphite.background[0]).toBeLessThan(tokens.Olive.background[0] - 8)

      // Every other colour carries a visible accent, and no two colours share a primary.
      for (const name of appColours.filter((colour) => colour !== 'Olive' && colour !== 'Graphite'))
        expect(spread(tokens[name].progress), `${scheme} ${name} accent`).toBeGreaterThan(
          spread(tokens.Olive.progress) + 15,
        )

      for (const [index, name] of appColours.entries())
        for (const other of appColours.slice(index + 1))
          expect(
            rgbDistance(tokens[name].primary, tokens[other].primary),
            `${scheme} ${name} against ${other}`,
          ).toBeGreaterThan(6)

      // The hue of each colour tells it apart: rose is red-led, blue is blue-led.
      expect(tokens.Rose.progress[0]).toBeGreaterThan(tokens.Rose.progress[1] + 30)
      expect(tokens.Blue.progress[2]).toBeGreaterThan(tokens.Blue.progress[0] + 30)
      expect(tokens.Emerald.progress[1]).toBeGreaterThan(tokens.Emerald.progress[0] + 30)
    }

    // Pick violet, then relaunch.
    await chooseAppColour(page, 'Violet')
    await closeAppearance(page)

    await expect
      .poll(() => queryDb<{ value: string }>(data, 'SELECT value FROM settings')[0]?.value)
      .toContain('"appColor":"violet"')

    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    const reopenedErrors = collectErrors(page)

    await useAppColorScheme(page)

    // Watch the document from its first byte: the colour must be set before the first React render
    // puts the top bar on screen.
    await page.addInitScript(() => {
      const seen = window as unknown as { __firstRender?: { color?: string; hue: string } }

      new MutationObserver((_, observer) => {
        if (!document.querySelector('.topbar')) return

        seen.__firstRender = {
          color: document.documentElement.dataset.color,
          hue: getComputedStyle(document.documentElement).getPropertyValue('--hue').trim(),
        }

        observer.disconnect()
      }).observe(document, { childList: true, subtree: true })
    })

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible()

    expect(
      await page.evaluate(() => (window as unknown as { __firstRender?: unknown }).__firstRender),
    ).toEqual({ color: 'violet', hue: '295' })

    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

// The sliders take the keyboard, so a test never depends on pointer maths. Home goes to 0% and
// PageUp adds 10%. Every key press also commits, so the value is saved.
const moveSlider = async (
  page: Page,
  name: 'Contrast' | 'Brightness',
  keys: string[],
): Promise<void> => {
  const popover = await openAppearance(page)
  const slider = popover.getByRole('slider', { name })

  await slider.focus()

  for (const key of keys) await page.keyboard.press(key)
}

const storedSettings = (data: string): Promise<string> =>
  Promise.resolve(queryDb<{ value: string }>(data, 'SELECT value FROM settings')[0]?.value ?? '')

test('lowering contrast softens the text of an open EPUB in place and keeps the place', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-contrast-'))
  const source = join(data, 'source.epub')

  await copyFile(resolve('tests/fixtures/garden.epub'), source)
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, source)
    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()

    const location = await page.locator('.epub-content').getAttribute('data-cfi')

    await page.locator('foliate-view').evaluate((element) => {
      ;(window as unknown as { __view: Element }).__view = element
    })

    await chooseReadingTheme(page, 'Dark')

    await expect
      .poll(() => epubDocument(page))
      .toMatchObject({ color: 'rgb(227, 229, 219)', background: 'rgb(32, 34, 30)' })

    // Contrast to 20%: the text moves toward the page but stays readable.
    await moveSlider(page, 'Contrast', ['Home', 'PageUp', 'PageUp'])
    await expect(page.getByRole('dialog').getByText('20%')).toBeVisible()

    const softened = await expect
      .poll(async () => (await epubDocument(page)).color)
      .not.toBe('rgb(227, 229, 219)')
      .then(() => epubDocument(page))

    const [r, g, b] = softened.color.match(/\d+/g)?.map(Number) ?? []

    expect(Math.min(r, g, b)).toBeLessThan(227)
    expect(softened.background).toBe('rgb(32, 34, 30)')

    await expect.poll(() => storedSettings(data)).toContain('"readingContrast":0.2')

    // Brightness to 0% blackens the page of a dark theme.
    await moveSlider(page, 'Brightness', ['Home'])

    await expect.poll(async () => (await epubDocument(page)).background).toBe('rgb(0, 0, 0)')

    await moveSlider(page, 'Brightness', ['End'])
    await expect.poll(async () => (await epubDocument(page)).background).toBe('rgb(32, 34, 30)')

    // Let the popover finish opening before the shot.
    await page.waitForTimeout(400)
    await page.screenshot({ path: 'tests/e2e/screenshots/appearance-reading-sliders.png' })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Appearance settings' })).toBeHidden()

    // A drag that ends with Escape, with no release on the slider, saves what the reader shows.
    const thumb = (await openAppearance(page)).getByRole('slider', { name: 'Contrast' })

    // Hovering waits for the popover to stop moving, so the box is where the thumb stays.
    await thumb.hover()
    const box = await thumb.boundingBox()

    if (!box) throw new Error('The contrast slider has no box.')

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 6 })
    await expect.poll(() => thumb.getAttribute('aria-valuenow')).not.toBe('20')

    const dragged = Number(await thumb.getAttribute('aria-valuenow'))

    expect(await storedSettings(data)).toContain('"readingContrast":0.2')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Appearance settings' })).toBeHidden()
    await page.waitForTimeout(600)

    await expect
      .poll(() => storedSettings(data))
      .toContain(`"readingContrast":${String(dragged / 100)}`)

    await page.mouse.up()

    await moveSlider(page, 'Contrast', ['Home', 'PageUp', 'PageUp'])
    await expect.poll(() => storedSettings(data)).toContain('"readingContrast":0.2')
    await page.keyboard.press('Escape')

    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __view: Element }).__view ===
          document.querySelector('foliate-view'),
      ),
    ).toBe(true)

    await expect(page.locator('.epub-content')).toHaveAttribute('data-cfi', location ?? '')

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.mouse.move(700, 700)
    await page.waitForTimeout(300)
    await page.screenshot({ path: 'tests/e2e/screenshots/epub-dark-low-contrast.png' })

    expect(errors).toEqual([])

    // The adjustment survives a relaunch.
    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled()
    await expect.poll(async () => (await epubDocument(page)).color).toBe(softened.color)
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('lowering brightness darkens a PDF page, and an adjusted light theme recolours it', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-appearance-brightness-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    await expect(page.locator('[data-page="1"] canvas[data-rendered=true]')).toBeVisible()

    // Light draws the paper as made. Dimming it recolours the page toward a darker paper.
    await chooseReadingTheme(page, 'Light')
    await expect.poll(async () => brightness(await paperPixel(page))).toBeGreaterThan(240)

    await moveSlider(page, 'Brightness', ['Home'])

    await expect.poll(async () => brightness(await paperPixel(page))).toBeLessThan(200)

    expect(brightness(await paperPixel(page))).toBeGreaterThan(100)

    await moveSlider(page, 'Brightness', ['End'])
    await expect.poll(async () => brightness(await paperPixel(page))).toBeGreaterThan(240)

    // On Dark the page reaches black.
    await chooseReadingTheme(page, 'Dark')
    await expect.poll(async () => brightness(await paperPixel(page))).toBeLessThan(60)
    expect(brightness(await paperPixel(page))).toBeGreaterThan(20)

    await moveSlider(page, 'Brightness', ['Home'])
    await expect.poll(async () => brightness(await paperPixel(page))).toBeLessThan(2)

    // Lower contrast, then look at the page.
    await moveSlider(page, 'Brightness', ['PageUp'])
    await moveSlider(page, 'Contrast', ['Home', 'PageUp', 'PageUp'])
    await page.keyboard.press('Escape')

    await expect(
      page
        .locator('[data-page="1"] .textLayer')
        .getByText('Pagina 1: El jardin de las palabras', { exact: true }),
    ).toBeVisible()

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.mouse.move(700, 700)
    await page.waitForTimeout(500)
    await page.screenshot({ path: 'tests/e2e/screenshots/pdf-dark-low-contrast.png' })

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

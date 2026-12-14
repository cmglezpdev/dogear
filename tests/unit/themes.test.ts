import { expect, test } from 'vitest'
import { ReadingThemeSchema } from '@shared/contracts'
import { colorValues } from '@shared/annotationLook'
import {
  adjustPalette,
  blendHighlight,
  contrastRatio,
  hexToRgb,
  highlightStyle,
  isAdjusted,
  minimumRatio,
  noAdjust,
  pdfPageColors,
  readingThemes,
  resolveReadingTheme,
  type ResolvedReadingTheme,
} from '@/readers/themes'

const themes = Object.keys(readingThemes) as ResolvedReadingTheme[]
const colors = Object.entries(colorValues)

test('auto follows the app theme and every other setting names itself', () => {
  expect(resolveReadingTheme('auto', false)).toBe('light')
  expect(resolveReadingTheme('auto', true)).toBe('dark')

  for (const setting of ReadingThemeSchema.options.filter((option) => option !== 'auto'))
    expect(resolveReadingTheme(setting, true)).toBe(setting)

  expect(Object.keys(readingThemes).sort()).toEqual(
    ReadingThemeSchema.options.filter((option) => option !== 'auto').sort(),
  )
})

test('every reading theme keeps its text legible on the plain page', () => {
  for (const theme of themes) {
    const { background, foreground } = readingThemes[theme]
    const ratio = contrastRatio(hexToRgb(foreground), hexToRgb(background))

    expect(ratio, theme).toBeGreaterThanOrEqual(theme === 'contrast' ? 7 : 4.5)
  }
})

test('links stay legible on every reading theme', () => {
  for (const theme of themes) {
    const { background, link } = readingThemes[theme]

    expect(contrastRatio(hexToRgb(link), hexToRgb(background)), theme).toBeGreaterThanOrEqual(4.5)
  }
})

test('every highlight colour keeps the text legible on every reading theme', () => {
  for (const theme of themes) {
    const { background, foreground } = readingThemes[theme]
    const style = highlightStyle(theme)

    for (const [name, value] of colors) {
      const color = hexToRgb(value)
      const page = blendHighlight(hexToRgb(background), color, style)
      // The highlight is drawn over the glyphs too, so the text is blended the same way.
      const text = blendHighlight(hexToRgb(foreground), color, style)

      expect(contrastRatio(hexToRgb(foreground), page), `${theme} ${name}`).toBeGreaterThanOrEqual(
        4.5,
      )

      expect(contrastRatio(text, page), `${theme} ${name} under the mark`).toBeGreaterThanOrEqual(
        4.5,
      )
    }
  }
})

test('a highlight stays visible against the page on every reading theme', () => {
  for (const theme of themes) {
    const { background } = readingThemes[theme]
    const style = highlightStyle(theme)

    for (const [name, value] of colors) {
      const page = hexToRgb(background)
      const marked = blendHighlight(page, hexToRgb(value), style)

      const difference = Math.max(
        ...marked.map((channel, index) => Math.abs(channel - page[index])),
      )

      expect(difference, `${theme} ${name}`).toBeGreaterThanOrEqual(12)
    }
  }
})

test('dark schemes screen their highlights and light schemes multiply them', () => {
  for (const theme of themes)
    expect(highlightStyle(theme).blend).toBe(
      readingThemes[theme].scheme === 'dark' ? 'screen' : 'multiply',
    )
})

// Slider positions in steps of 0.05 on both axes.
const positions = Array.from({ length: 21 }, (_, step) => step / 20)

const grid = positions.flatMap((contrast) =>
  positions.map((brightness) => ({ contrast, brightness })),
)

const luminanceOf = (hex: string): number => contrastRatio(hexToRgb(hex), [0, 0, 0]) / 20 - 0.05

test('no adjustment returns the palette as designed', () => {
  for (const theme of themes)
    expect(adjustPalette(readingThemes[theme], noAdjust)).toEqual(readingThemes[theme])

  expect(isAdjusted(noAdjust)).toBe(false)
})

test('the light theme draws a PDF as made until something is adjusted', () => {
  expect(pdfPageColors('light')).toBeUndefined()
  expect(pdfPageColors('light', noAdjust)).toBeUndefined()
  expect(pdfPageColors('light', { contrast: 0.9, brightness: 1 })).toBeDefined()
  expect(pdfPageColors('light', { contrast: 1, brightness: 0.9 })).toBeDefined()

  expect(pdfPageColors('dark', { contrast: 0.5, brightness: 1 })).toEqual({
    background: adjustPalette(readingThemes.dark, { contrast: 0.5, brightness: 1 }).background,
    foreground: adjustPalette(readingThemes.dark, { contrast: 0.5, brightness: 1 }).foreground,
  })
})

test('plain text and links stay legible at every slider position on every theme', () => {
  for (const theme of themes)
    for (const adjust of grid) {
      const { background, foreground, link } = adjustPalette(readingThemes[theme], adjust)
      const page = hexToRgb(background)
      const where = `${theme} ${JSON.stringify(adjust)}`

      expect(contrastRatio(hexToRgb(foreground), page), `text ${where}`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(hexToRgb(link), page), `link ${where}`).toBeGreaterThanOrEqual(4.5)
    }
})

test('text under every highlight colour keeps 3:1 at every slider position on every theme', () => {
  for (const theme of themes) {
    const style = highlightStyle(theme)

    for (const adjust of grid) {
      const { background, foreground } = adjustPalette(readingThemes[theme], adjust)

      for (const [name, value] of colors) {
        const color = hexToRgb(value)
        const page = blendHighlight(hexToRgb(background), color, style)
        const text = blendHighlight(hexToRgb(foreground), color, style)

        expect(
          contrastRatio(text, page),
          `${theme} ${name} ${JSON.stringify(adjust)}`,
        ).toBeGreaterThanOrEqual(3)
      }
    }
  }
})

test('a highlight stays visible on an adjusted page', () => {
  for (const theme of themes) {
    const style = highlightStyle(theme)

    for (const adjust of grid) {
      const page = hexToRgb(adjustPalette(readingThemes[theme], adjust).background)

      for (const [name, value] of colors) {
        const marked = blendHighlight(page, hexToRgb(value), style)

        const difference = Math.max(
          ...marked.map((channel, index) => Math.abs(channel - page[index])),
        )

        expect(difference, `${theme} ${name} ${JSON.stringify(adjust)}`).toBeGreaterThanOrEqual(8)
      }
    }
  }
})

test('brightness 0 gives a black page on a dark scheme and a darker, still readable page on a light one', () => {
  for (const theme of themes) {
    const palette = readingThemes[theme]
    const dimmed = adjustPalette(palette, { contrast: 1, brightness: 0 })

    if (palette.scheme === 'dark') expect(dimmed.background, theme).toBe('#000000')
    else expect(luminanceOf(dimmed.background), theme).toBeLessThan(luminanceOf(palette.background))
  }
})

test('lowering contrast moves the text toward the page and lowering brightness darkens the page', () => {
  for (const theme of themes) {
    const palette = readingThemes[theme]
    const page = hexToRgb(palette.background)
    let ratio = contrastRatio(hexToRgb(palette.foreground), page)

    for (const contrast of [0.8, 0.6, 0.4, 0.2, 0]) {
      const next = contrastRatio(
        hexToRgb(adjustPalette(palette, { contrast, brightness: 1 }).foreground),
        page,
      )

      expect(next, `${theme} ${contrast}`).toBeLessThanOrEqual(ratio)
      ratio = next
    }

    let light = luminanceOf(palette.background)

    for (const brightness of [0.8, 0.6, 0.4, 0.2, 0]) {
      const next = luminanceOf(adjustPalette(palette, { contrast: 1, brightness }).background)

      expect(next, `${theme} ${brightness}`).toBeLessThanOrEqual(light)
      light = next
    }
  }
})

test('a light page darkens as far as its body text allows, and its link keeps the floor', () => {
  for (const theme of themes) {
    const palette = readingThemes[theme]

    if (palette.scheme === 'dark') continue

    const dimmed = adjustPalette(palette, { contrast: 1, brightness: 0 })
    const page = hexToRgb(dimmed.background)

    // The sepia link starts near the floor, so it must not be what stops the page.
    expect(luminanceOf(dimmed.background), theme).toBeLessThan(
      luminanceOf(palette.background) * 0.8,
    )

    for (const adjust of grid) {
      const { background, link } = adjustPalette(palette, adjust)

      expect(
        contrastRatio(hexToRgb(link), hexToRgb(background)),
        `${theme} ${JSON.stringify(adjust)}`,
      ).toBeGreaterThanOrEqual(minimumRatio)
    }

    expect(contrastRatio(hexToRgb(dimmed.foreground), page), theme).toBeGreaterThanOrEqual(
      minimumRatio,
    )
  }
})

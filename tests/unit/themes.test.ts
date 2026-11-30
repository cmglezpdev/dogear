import { expect, test } from 'vitest'
import { ReadingThemeSchema } from '@shared/contracts'
import { colorValues } from '@/readers/annotations'
import {
  blendHighlight,
  contrastRatio,
  hexToRgb,
  highlightStyle,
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

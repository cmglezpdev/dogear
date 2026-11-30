import type { ReadingTheme } from '@shared/contracts'

// Reading themes. Every consumer reads this table: the EPUB styles, the PDF page colours, the
// highlight blend and the area around the page. Colour literals are fine here, as in colorValues.

export type ResolvedReadingTheme = Exclude<ReadingTheme, 'auto'>

export interface ReadingPalette {
  background: string
  foreground: string
  link: string
  scheme: 'light' | 'dark'
}

export const readingThemes: Record<ResolvedReadingTheme, ReadingPalette> = {
  // The colours the app's own light and dark tokens use, so the defaults match the old look.
  light: { background: '#f8f7f3', foreground: '#292b26', link: '#292b26', scheme: 'light' },
  sepia: { background: '#f4ecd8', foreground: '#433422', link: '#8a3b12', scheme: 'light' },
  dark: { background: '#20221e', foreground: '#e3e5db', link: '#e3e5db', scheme: 'dark' },
  contrast: { background: '#000000', foreground: '#ffffff', link: '#ffe34d', scheme: 'dark' },
}

// `auto` follows the app theme, which main applies to prefers-color-scheme.
export function resolveReadingTheme(
  setting: ReadingTheme,
  prefersDark: boolean,
): ResolvedReadingTheme {
  if (setting === 'auto') return prefersDark ? 'dark' : 'light'

  return setting
}

// PDF pages are canvases. PDF.js recolours them with `pageColors` and leaves images alone. The
// light theme draws the page as the PDF made it, so it passes none.
export function pdfPageColors(
  theme: ResolvedReadingTheme,
): { background: string; foreground: string } | undefined {
  if (theme === 'light') return undefined

  const { background, foreground } = readingThemes[theme]

  return { background, foreground }
}

// Highlights

export type Rgb = readonly [number, number, number]

export interface HighlightStyle {
  blend: 'multiply' | 'screen'
  opacity: number
}

// Multiply vanishes on a dark page, so a dark scheme screens its highlights instead.
export function highlightStyle(theme: ResolvedReadingTheme): HighlightStyle {
  return readingThemes[theme].scheme === 'dark'
    ? { blend: 'screen', opacity: 0.3 }
    : { blend: 'multiply', opacity: 0.36 }
}

export function hexToRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16)

  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

// What a highlight does to one pixel: the element's blend mode, then its opacity over the backdrop.
export function blendHighlight(backdrop: Rgb, color: Rgb, style: HighlightStyle): Rgb {
  const mix = (under: number, over: number): number => {
    const blended =
      style.blend === 'multiply' ? (under * over) / 255 : 255 - ((255 - under) * (255 - over)) / 255

    return (1 - style.opacity) * under + style.opacity * blended
  }

  return [mix(backdrop[0], color[0]), mix(backdrop[1], color[1]), mix(backdrop[2], color[2])]
}

// WCAG 2.x relative luminance and contrast ratio.
function luminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) => {
    const value = channel / 255

    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (light + 0.05) / (dark + 0.05)
}

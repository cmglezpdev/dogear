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

// Manual adjustments. 1 and 1 is the theme as designed.
export interface ReadingAdjust {
  // 1 keeps the designed text colour; lower moves it toward the page, down to `minimumRatio`.
  contrast: number
  // 1 keeps the designed page; lower mixes it toward black.
  brightness: number
}

export const noAdjust: ReadingAdjust = { contrast: 1, brightness: 1 }

export const isAdjusted = ({ contrast, brightness }: ReadingAdjust): boolean =>
  contrast < 1 || brightness < 1

// The lowest WCAG ratio plain text and links reach at any slider position. WCAG asks 4.5 for body
// text, but light text on a dark page loses ratio under a screened highlight: at 4.5 the yellow mark
// takes it just under 3:1. 5.5 keeps text under every mark at 3:1 or more with margin, and the
// legibility test walks the slider grid to prove it.
export const minimumRatio = 5.5

// A light page darkens only until the designed text would fall to this ratio, so the text can
// always stay above `minimumRatio`. A dark page can go all the way to black, because darkening it
// raises the ratio of its light text.
const darkestLightPageRatio = minimumRatio + 0.5

// The one place a palette is adjusted. Every consumer (EPUB styles, PDF page colours, the area
// around the page, the highlight maths) takes the palette this returns, and none mixes colours.
export function adjustPalette(palette: ReadingPalette, adjust: ReadingAdjust): ReadingPalette {
  if (!isAdjusted(adjust)) return palette

  const designed = hexToRgb(palette.background)
  const text = hexToRgb(palette.foreground)
  const black: Rgb = [0, 0, 0]

  // Brightness mixes the page toward black.
  const toward = (amount: number): Rgb => roundRgb(mixRgb(designed, black, amount))

  const farthest =
    palette.scheme === 'dark'
      ? 1
      : largestAmount((amount) => contrastRatio(text, toward(amount)) >= darkestLightPageRatio)

  const page = toward((1 - adjust.brightness) * farthest)

  // Contrast then sets each text colour from its ratio on that page. Position 1 keeps the designed
  // colour, position 0 gives `minimumRatio`, and positions between interpolate the ratio.
  const foreground = softenText(text, page, adjust.contrast)
  const link = softenText(holdLink(hexToRgb(palette.link), text, page), page, adjust.contrast)

  return {
    ...palette,
    background: rgbToHex(page),
    foreground: rgbToHex(foreground),
    link: rgbToHex(link),
  }
}

// Only the body text limits how far a page darkens, so a link with less contrast than the text can
// fall under the floor on a darkened page. It then moves toward the body text, which holds the
// floor on every page, by the least amount that reaches `minimumRatio`.
function holdLink(link: Rgb, text: Rgb, page: Rgb): Rgb {
  const fromText = (amount: number): Rgb => roundRgb(mixRgb(text, link, amount))

  return fromText(largestAmount((amount) => contrastRatio(fromText(amount), page) >= minimumRatio))
}

// The text colour the designed one becomes on `page` at this contrast: it moves toward the page
// until its ratio is `minimumRatio + contrast * (designed ratio - minimumRatio)`.
function softenText(designed: Rgb, page: Rgb, contrast: number): Rgb {
  const full = contrastRatio(designed, page)

  if (contrast >= 1 || full <= minimumRatio) return designed

  const target = minimumRatio + contrast * (full - minimumRatio)

  // The ratio falls as the colour nears the page. Search on the rounded colour, so the result
  // the page draws never rounds under the target.
  let reach = 0
  let beyond = 1

  for (let step = 0; step < 24; step++) {
    const middle = (reach + beyond) / 2

    if (contrastRatio(roundRgb(mixRgb(designed, page, middle)), page) >= target) reach = middle
    else beyond = middle
  }

  return roundRgb(mixRgb(designed, page, reach))
}

// The largest amount in 0..1 for which `holds` is true, given that it holds at 0 and fails past a point.
function largestAmount(holds: (amount: number) => boolean): number {
  let reach = 0
  let beyond = 1

  if (holds(1)) return 1

  for (let step = 0; step < 24; step++) {
    const middle = (reach + beyond) / 2

    if (holds(middle)) reach = middle
    else beyond = middle
  }

  return reach
}

const mixRgb = (from: Rgb, to: Rgb, amount: number): Rgb => [
  from[0] + (to[0] - from[0]) * amount,
  from[1] + (to[1] - from[1]) * amount,
  from[2] + (to[2] - from[2]) * amount,
]

const roundRgb = (color: Rgb): Rgb => [
  Math.round(color[0]),
  Math.round(color[1]),
  Math.round(color[2]),
]

const rgbToHex = (color: Rgb): string =>
  `#${color.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`

// PDF pages are canvases, recoloured after rendering by `recolourPage`. The light theme draws the
// page as the PDF made it, so with nothing adjusted it has no colours.
export function pdfPageColors(
  theme: ResolvedReadingTheme,
  adjust: ReadingAdjust = noAdjust,
): { background: string; foreground: string } | undefined {
  if (theme === 'light' && !isAdjusted(adjust)) return undefined

  const { background, foreground } = adjustPalette(readingThemes[theme], adjust)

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

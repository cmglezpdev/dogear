import type { EpubTypography } from '@shared/contracts'
import type { ReadingPalette } from './themes'

const fontFamilies: Record<EpubTypography['font'], string> = {
  serif: "Georgia, 'Times New Roman', serif",
  sans: 'Inter, ui-sans-serif, system-ui, sans-serif',
}

// Narrow margins give the text a wider column.
export const columnWidths: Record<EpubTypography['margins'], string> = {
  narrow: '960px',
  medium: '760px',
  wide: '580px',
}

// The stylesheet Foliate injects into every section of the book. Foliate paints the area around the
// text from the background it read when the section loaded; --theme-bg-color makes it use this one.
export function epubCss(palette: ReadingPalette, typography: EpubTypography): string {
  return `
      :root { color-scheme: ${palette.scheme}; }
      html { color: ${palette.foreground}; background: ${palette.background}; --theme-bg-color: ${palette.background}; }
      body { font-family: ${fontFamilies[typography.font]}; font-size: ${typography.fontSize}px; line-height: ${typography.lineHeight}; }
      h1,h2,h3 { line-height: 1.35; font-weight: 400; } a { color: ${palette.link}; }
    `
}

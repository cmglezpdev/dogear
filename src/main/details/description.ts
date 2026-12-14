import { escapeXml } from './xml'

interface DescriptionFormat {
  read: (written: string | undefined) => string | undefined
  write: (text: string | null) => string | null
}

// Dogear keeps plain text. Text that would read back as HTML is written as HTML, so it survives.
const format = (isHtml: RegExp): DescriptionFormat => ({
  read: (written) => (written && isHtml.test(written) ? plainText(written) : written),
  write: (text) =>
    text && isHtml.test(text) ? `<p>${escapeXml(text).replaceAll('\n', '<br>')}</p>` : text,
})

// An EPUB description is often HTML, sometimes with no more than one entity.
export const epubDescription = format(/<\/?[a-z][^>]*>|&#?\w+;/i)

// A PDF description is plain text, but calibre writes its HTML there, which starts with a block.
export const pdfDescription = format(/^\s*<(p|div|h\d|ul|ol)\b[^>]*>/i)

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function plainText(html: string): string {
  return html
    .replace(/<!--.*?-->/gs, '')
    .replace(/<(br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (written, decimal, hex, name) => {
      if (name) return entities[name] ?? written

      const code = decimal ? Number(decimal) : parseInt(hex, 16)

      return code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

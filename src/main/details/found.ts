import { BookDetailsSchema, type BookDetails } from '@shared/contracts'

export type FoundDetails = Omit<BookDetails, 'title'> & { title: string | null }

export type DetailName = keyof BookDetails

const names = BookDetailsSchema.keyof().options

export const sameDetails = (found: FoundDetails, details: BookDetails): boolean =>
  names.every((name) => found[name] === details[name])

export function foundDetails(written: Partial<Record<DetailName, string | null>>): FoundDetails {
  const values: Partial<Record<DetailName, unknown>> = {
    ...written,
    description: plainText(written.description ?? ''),
    published: partialDate(written.published ?? ''),
    series_number: written.series_number ? Number(written.series_number) : null,
  }

  return Object.fromEntries(
    names.map((name) => {
      const value = BookDetailsSchema.shape[name].safeParse(values[name] ?? null)

      return [name, value.success ? value.data : null]
    }),
  ) as FoundDetails
}

function partialDate(text: string): string | null {
  const date = text.trim()

  // Calibre writes this one for a book without a date.
  if (date.startsWith('0101-01-01')) return null

  return (
    [10, 7, 4]
      .map((length) => date.slice(0, length))
      .find((part) => part && BookDetailsSchema.shape.published.safeParse(part).success) ?? null
  )
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function plainText(html: string): string {
  if (!/<\/?[a-z][^>]*>|&#?\w+;/i.test(html)) return html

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

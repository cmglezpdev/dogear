import { BookDetailsSchema, type BookDetails } from '@shared/contracts'

export type FoundDetails = Omit<BookDetails, 'title'> & { title: string | null }

export type DetailName = keyof BookDetails

export const detailNames = BookDetailsSchema.keyof().options

export const sameDetails = (found: FoundDetails, details: BookDetails): boolean =>
  detailNames.every((name) => found[name] === details[name])

export function foundDetails(written: Partial<Record<DetailName, string | null>>): FoundDetails {
  const values: Partial<Record<DetailName, unknown>> = {
    ...written,
    published: partialDate(written.published ?? ''),
    series_number: written.series_number ? Number(written.series_number) : null,
  }

  return Object.fromEntries(
    detailNames.map((name) => {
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

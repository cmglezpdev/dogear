import { BookDetailsSchema, type BookDetails } from '@shared/contracts'

export type DetailName = keyof BookDetails

export type DetailsDraft = Partial<Record<DetailName, string>>

export const fieldText = (details: BookDetails, name: DetailName): string =>
  String(details[name] ?? '')

export const draftChanges = (draft: DetailsDraft, details: BookDetails): boolean =>
  BookDetailsSchema.keyof().options.some(
    (name) => draft[name] !== undefined && draft[name] !== fieldText(details, name),
  )

export function parseDraft(draft: DetailsDraft, details: BookDetails) {
  const { series_number, ...texts } = draft
  const number = series_number?.trim()

  return BookDetailsSchema.safeParse({
    ...details,
    ...texts,
    ...(number === undefined ? {} : { series_number: number ? Number(number) : null }),
  })
}

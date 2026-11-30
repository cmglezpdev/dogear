import type { Annotation } from '@shared/contracts'
import { plainText } from '@shared/markdown'

export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

export function noteSearchText(annotation: Annotation): string {
  const body = plainText(annotation.body)

  return foldText(
    annotation.mark.type === 'highlight' ? [body, annotation.mark.quote].join('\n') : body,
  )
}

export function matchesSearch(searchText: string, query: string): boolean {
  return foldText(query)
    .split(/\s+/u)
    .every((term) => searchText.includes(term))
}

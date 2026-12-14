import type { Annotation, ExportOptions } from './contracts'
import { plainText } from './markdown'

// `drawn` puts the highlight or the ink itself in the file. A comment is plain text, and null when
// there is none to write. Only a sticky note has an empty one, because the note is the mark.
export interface ExportMark {
  annotation: Annotation
  drawn: boolean
  comment: string | null
}

export function selectMarks(annotations: Annotation[], options: ExportOptions): ExportMark[] {
  return annotations.flatMap((annotation): ExportMark[] => {
    if (!options.colors.includes(annotation.color)) return []

    const { type } = annotation.mark
    const text = options.notes ? plainText(annotation.body) : ''

    if (type === 'note') return options.notes ? [{ annotation, drawn: false, comment: text }] : []

    const drawn = type === 'highlight' ? options.highlights : options.drawings
    const comment = text || null

    return drawn || comment !== null ? [{ annotation, drawn, comment }] : []
  })
}

import { randomUUID } from 'node:crypto'
import {
  AnnotationSchema,
  BookIdSchema,
  type Annotation,
  type AnnotationColor,
  type Point,
  type Stroke,
} from '@shared/contracts'

const book_id = BookIdSchema.parse('a'.repeat(64))

interface Extra {
  body?: string
  color?: AnnotationColor
}

const annotation = (locator: unknown, mark: unknown, { body = '', color = 'yellow' }: Extra) =>
  AnnotationSchema.parse({
    id: randomUUID(),
    book_id,
    created_at: '2026-03-10T09:30:00.000Z',
    updated_at: '2026-03-11T10:45:00.000Z',
    body,
    color,
    locator,
    mark,
  })

export const epubHighlight = (cfi: string, quote: string, extra: Extra = {}): Annotation =>
  annotation({ kind: 'epub', cfi }, { type: 'highlight', quote }, extra)

export const epubNote = (cfi: string, body: string): Annotation =>
  annotation({ kind: 'epub', cfi }, { type: 'note' }, { body })

export const pdfHighlight = (
  rects: { x: number; y: number; width: number; height: number }[],
  extra: Extra = {},
): Annotation =>
  annotation({ kind: 'pdf', page: 1 }, { type: 'highlight', quote: 'Words', rects }, extra)

export const pdfNote = (point: Point | undefined, body: string): Annotation =>
  annotation({ kind: 'pdf', page: 1 }, { type: 'note', point }, { body })

export const pdfInk = (strokes: Stroke[], extra: Extra = {}): Annotation =>
  annotation({ kind: 'pdf', page: 1 }, { type: 'ink', strokes }, extra)

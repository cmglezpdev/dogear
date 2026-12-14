import type { AnnotationColor, Point } from './contracts'

export const colorValues: Record<AnnotationColor, string> = {
  yellow: '#f1cc43',
  red: '#ee7773',
  green: '#80bc79',
  blue: '#78a9e5',
}

// Where the centre of a PDF sticky note sits when its mark holds no point.
export const defaultNotePoint: Point = { x: 0.94, y: 0.04 }

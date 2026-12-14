export const highlights = [
  { color: 'yellow', label: 'Yellow' },
  { color: 'red', label: 'Red' },
  { color: 'green', label: 'Green' },
  { color: 'blue', label: 'Blue' },
] as const

export type HighlightColor = (typeof highlights)[number]['color']

export interface Note {
  id: string
  color: HighlightColor
  quote: string
  comment: string
}

export const notes = {
  list: {
    id: 'list',
    color: 'yellow',
    quote: 'Every line you mark lands in a list beside the page.',
    comment: 'This list. Click a note.',
  },
  draw: {
    id: 'draw',
    color: 'blue',
    quote: 'draw on the PDF.',
    comment: 'Angry circles, finally.',
  },
  gap: {
    id: 'gap',
    color: 'green',
    quote: 'Miss a day and it leaves a gap.',
    comment: '25 days and counting.',
  },
  exported: {
    id: 'exported',
    color: 'red',
    quote: 'Export a book and your notes go inside the file, so other apps can open them.',
    comment: 'No hostages.',
  },
} satisfies Record<string, Note>

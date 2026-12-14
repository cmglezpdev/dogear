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
  stopped: {
    id: 'stopped',
    color: 'yellow',
    quote: 'It opens on the page where you stopped.',
    comment: 'The whole idea.',
  },
  pen: {
    id: 'pen',
    color: 'blue',
    quote: 'a pen and sticky notes.',
    comment: 'Angry circles, finally.',
  },
  squares: {
    id: 'squares',
    color: 'green',
    quote: 'Every day you read fills a square.',
    comment: '25 days in a row!',
  },
  exported: {
    id: 'exported',
    color: 'red',
    quote: 'Export a book whenever you want.',
    comment: 'Notes go with it.',
  },
} satisfies Record<string, Note>

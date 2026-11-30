import { expect, test } from 'vitest'
import { BookIdSchema, type PdfAnnotation } from '@shared/contracts'
import { foldText, matchesSearch, noteSearchText } from '@shared/search'

function annotation(mark: PdfAnnotation['mark'], body = ''): PdfAnnotation {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    book_id: BookIdSchema.parse('a'.repeat(64)),
    locator: { kind: 'pdf', page: 1 },
    color: 'yellow',
    body,
    mark,
    created_at: '2026-11-29T12:00:00Z',
    updated_at: '2026-11-29T12:00:00Z',
  }
}

test('folds case and diacritics', () => {
  expect(foldText('JARDÍN y cafe\u0301')).toBe('jardin y cafe')
})

test.each([
  ['Jardín', 'jardin'],
  ['jardin', 'JARDÍN'],
  ['LECTURA', 'lectura'],
])('matches %j with %j', (text, query) => {
  expect(matchesSearch(foldText(text), query)).toBe(true)
})

test('searches a highlight quote and its comment together', () => {
  const item = annotation(
    {
      type: 'highlight',
      quote: 'El jardín de las palabras',
      rects: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.02 }],
    },
    'Una **reflexión**',
  )

  const text = noteSearchText(item)

  expect(matchesSearch(text, 'JARDIN')).toBe(true)
  expect(matchesSearch(text, 'reflexion')).toBe(true)
  expect(matchesSearch(text, 'reflexion palabras')).toBe(true)
  expect(matchesSearch(text, 'jardin ausente')).toBe(false)
})

test('searches visible comment text without Markdown markup or hidden link URLs', () => {
  const text = noteSearchText(
    annotation({ type: 'note' }, '**Reflexión** con [lectura](https://example.com/oculto)'),
  )

  expect(matchesSearch(text, 'REFLEXION lectura')).toBe(true)
  expect(matchesSearch(text, '**')).toBe(false)
  expect(matchesSearch(text, 'https://example.com/oculto')).toBe(false)
  expect(matchesSearch(text, 'oculto')).toBe(false)
})

test('requires every whitespace-separated term, in any order', () => {
  expect(matchesSearch('el jardin de las palabras', '  palabras\tJARDIN\n')).toBe(true)
  expect(matchesSearch('el jardin de las palabras', 'jardin mar')).toBe(false)
})

test.each(['', ' ', '\t\n'])('a blank query %j matches every text', (query) => {
  expect(matchesSearch('', query)).toBe(true)
  expect(matchesSearch('jardin', query)).toBe(true)
})

const marks: PdfAnnotation['mark'][] = [
  { type: 'note', point: { x: 0.1, y: 0.2 } },
  {
    type: 'ink',
    strokes: [
      {
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.3, y: 0.4 },
        ],
        width: 0.003,
      },
    ],
  },
]

test.each(marks)('$type searches only its body', (mark) => {
  expect(matchesSearch(noteSearchText(annotation(mark)), 'nota')).toBe(false)
  expect(matchesSearch(noteSearchText(annotation(mark, 'Un jardín')), 'JARDIN')).toBe(true)
})

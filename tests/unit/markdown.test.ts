import { expect, test } from 'vitest'
import { plainText } from '@shared/markdown'

test('legacy paragraphs and line breaks stay unchanged', () => {
  const text = 'línea uno\nlínea dos\n\nsegundo párrafo'

  expect(plainText(text)).toBe(text)
})

test.each([
  [
    '**negrita** y *cursiva* con `código` y [enlace](https://example.com)',
    'negrita y cursiva con código y enlace',
  ],
  ['- uno\n- dos', 'uno\ndos'],
  ['1. uno\n2. dos', 'uno\ndos'],
  ['> una cita\n> seguida', 'una cita\nseguida'],
  ['### Título', 'Título'],
  ['2 \\* 3', '2 * 3'],
  ['<span>literal</span>', '<span>literal</span>'],
  ['', ''],
])('projects %j to plain text', (markdown, text) => {
  expect(plainText(markdown)).toBe(text)
})

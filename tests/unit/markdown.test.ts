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
  ['### Heading', 'Heading'],
  ['2 \\* 3', '2 * 3'],
  ['<span>literal</span>', '<span>literal</span>'],
  ['', ''],
])('projects %j to plain text', (markdown, text) => {
  expect(plainText(markdown)).toBe(text)
})

test.each([
  ['Tom &amp; Jerry', 'Tom & Jerry'],
  ['1 &lt; 2 &gt; 0 &quot;ok&quot;', '1 < 2 > 0 "ok"'],
  ['it&#39;s &#x41;&#66;', "it's AB"],
  ['**Tom &amp; Jerry** y [a &lt; b](https://example.com)', 'Tom & Jerry y a < b'],
  ['- uno &amp; dos\n- tres', 'uno & dos\ntres'],
  ['&amp;amp; &#0; &#1114112; &copy;', '&amp; &#0; &#1114112; &copy;'],
  // Code spans and escapes are not entity-decoded in the editor either
  ['`&amp;` y \\&amp;', '&amp; y &amp;'],
])('decodes entities in %j', (markdown, text) => {
  expect(plainText(markdown)).toBe(text)
})

test.each([
  ['---', '---'],
  ['    sangría\n    segunda', 'sangría\n    segunda'],
  ['```\ncódigo\n```', '```\ncódigo\n```'],
  ['| a | b |\n|---|---|\n| 1 | 2 |', '| a | b |\n|---|---|\n| 1 | 2 |'],
  ['~~tachado~~ y más', '~~tachado~~ y más'],
  ['# Capítulo', '# Capítulo'],
  ['![texto](https://example.com/a.png)', '![texto](https://example.com/a.png)'],
  ['[a]: https://example.com', '[a]: https://example.com'],
  ['- [ ] tarea\n- [x] hecha', '[ ] tarea\n[x] hecha'],
  ['línea\n===', 'línea\n==='],
])('keeps the constructs the editor cannot hold as text in %j', (markdown, text) => {
  expect(plainText(markdown)).toBe(text)
})

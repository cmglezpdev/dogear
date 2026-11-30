import { afterEach, expect, test, vi } from 'vitest'
import { MarkdownManager } from '@tiptap/markdown'
import { extensions, markdown } from '@/readers/richTextSchema'
import { plainText } from '@shared/markdown'

const codec = new MarkdownManager({ extensions, marked: markdown.options.marked })

type Node = { type: string; text?: string; content?: Node[] }

// A document of one paragraph whose lines are separated by hard breaks, as the editor types them.
function paragraph(lines: string[]): Node {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: lines.flatMap((text, index) => [
          ...(index ? [{ type: 'hardBreak' }] : []),
          { type: 'text', text },
        ]),
      },
    ],
  }
}

afterEach(() => vi.unstubAllGlobals())

test.each([
  [['# Capítulo']],
  [['#### Cuatro']],
  [['1) uno']],
  [['2. dos']],
  [['- guion']],
  [['+ más']],
  [['> cita']],
  [['---']],
  [['texto', '===']],
  [['texto', '---']],
  [['| a | b |', '|---|---|']],
  [['Tom & Jerry']],
  [['3.14 y 1990.']],
  [['línea', '- otra', '2) más']],
])('typed text %j survives serialize and parse', (lines) => {
  const doc = paragraph(lines)
  const markdown = codec.serialize(doc)

  expect(codec.parse(markdown)).toEqual(doc)
  expect(codec.serialize(codec.parse(markdown))).toBe(markdown)
  expect(plainText(markdown)).toBe(lines.join('\n'))
})

test('block markers get one backslash and no more', () => {
  expect(codec.serialize(paragraph(['1) uno', '# dos', '\\# tres']))).toBe(
    '1\\) uno  \n\\# dos  \n\\\\# tres',
  )
})

test('markers inside quotes and list items stay literal too', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '- anidado' }] }],
          },
        ],
      },
    ],
  }

  expect(codec.parse(codec.serialize(doc))).toEqual(doc)
})

test.each([
  ['---', '---'],
  ['    sangría', '    sangría'],
  ['```\ncódigo\n```', '```\ncódigo\n```'],
  ['| a | b |\n|---|---|\n| 1 | 2 |', '| a | b |\n|---|---|\n| 1 | 2 |'],
  ['~~tachado~~ y más', '~~tachado~~ y más'],
  ['# Capítulo', '# Capítulo'],
  ['![texto](https://example.com/a.png)', '![texto](https://example.com/a.png)'],
  ['[a]: https://example.com', '[a]: https://example.com'],
  ['línea\n===', 'línea\n==='],
])('legacy body %j loads as the same text', (markdown, text) => {
  expect(codec.parse(markdown).content).toEqual([
    { type: 'paragraph', content: [{ type: 'text', text }] },
  ])
})

test('level 3 headings, lists and marks still load as structure', () => {
  const [heading, list] = codec.parse('### Heading\n\n- **uno** y `dos`').content ?? []

  expect(heading).toMatchObject({ type: 'heading', attrs: { level: 3 } })
  expect(list.type).toBe('bulletList')
})

test('task items keep their brackets', () => {
  const [list] = codec.parse('- [ ] tarea\n- [x] hecha').content ?? []
  const texts = list.content?.map((item) => item.content?.[0].content?.[0].text)

  expect(texts).toEqual(['[ ] tarea', '[x] hecha'])
})

test('html never reaches the DOM parser and stays literal text', () => {
  class Throwing {
    parseFromString(): never {
      throw new Error('html reached the DOM parser')
    }
  }

  vi.stubGlobal('window', { DOMParser: Throwing })

  expect(codec.parse('<b>negrita</b> y <i>más</i>').content).toEqual([
    { type: 'paragraph', content: [{ type: 'text', text: '<b>negrita</b> y <i>más</i>' }] },
  ])

  expect(codec.parse('<div>\nbloque\n</div>').content).toEqual([
    { type: 'paragraph', content: [{ type: 'text', text: '<div>\nbloque\n</div>' }] },
  ])

  expect(plainText('<b>negrita</b>')).toBe('<b>negrita</b>')
})

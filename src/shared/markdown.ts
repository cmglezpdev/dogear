import { Marked, Tokenizer, type Token, type TokenizerObject, type Tokens } from 'marked'

// Annotation bodies are Markdown, but the editor's schema holds only paragraphs, soft and hard
// breaks, level 3 headings, quotes, lists, bold, italic, inline code and http, https and mailto
// links. This lexer turns every other construct into literal text, so a legacy or pasted body
// never loses a character when the editor loads it. The editor and `plainText()` both use it.

const base = Tokenizer.prototype

function literalText(raw: string): Tokens.Text {
  return { type: 'text', raw, text: raw }
}

function literalParagraph(raw: string): Tokens.Paragraph {
  const text = raw.replace(/\n+$/, '')

  return { type: 'paragraph', raw, text, tokens: [literalText(text)] }
}

const literalBlock = (token: { raw: string } | undefined) => token && literalParagraph(token.raw)

const literalTokenizer = {
  // Block constructs the schema cannot hold
  code: function (src) {
    return literalBlock(base.code.call(this, src))
  },
  fences: function (src) {
    return literalBlock(base.fences.call(this, src))
  },
  table: function (src) {
    return literalBlock(base.table.call(this, src))
  },
  hr: function (src) {
    return literalBlock(base.hr.call(this, src))
  },
  def: function (src) {
    return literalBlock(base.def.call(this, src))
  },
  html: function (src) {
    return literalBlock(base.html.call(this, src))
  },
  lheading: function (src) {
    return literalBlock(base.lheading.call(this, src))
  },
  heading: function (src) {
    const token = base.heading.call(this, src)

    return token?.depth === 3 ? token : literalBlock(token)
  },
  // GFM task items are plain list items whose `[ ]` stays visible
  list: function (src) {
    const token = base.list.call(this, src)

    for (const item of token?.items ?? []) {
      if (!item.task) continue

      const [box, ...rest] = item.tokens
      const text = literalText(box.raw)

      item.task = false
      delete item.checked
      item.tokens = rest

      if (rest[0] && 'tokens' in rest[0] && rest[0].tokens) rest[0].tokens.unshift(text)
      else item.tokens.unshift({ type: 'text', raw: text.raw, text: text.text, tokens: [text] })
    }

    return token
  },
  // Inline constructs the schema cannot hold
  tag: function (src) {
    const token = base.tag.call(this, src)

    return token && literalText(token.raw)
  },
  del: function (src, maskedSrc, prevChar) {
    const token = base.del.call(this, src, maskedSrc, prevChar)

    return token && literalText(token.raw)
  },
  link: function (src) {
    const token = base.link.call(this, src)

    return token?.type === 'image' ? literalText(token.raw) : token
  },
} as TokenizerObject

export const markdownLexer = new Marked({ tokenizer: literalTokenizer })

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"' }

// The inverse of the editor's `&`, `<` and `>` encoding, with the numeric forms Markdown allows.
function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(amp|lt|gt|quot));/g,
    (match, decimal?: string, hex?: string, name?: string) => {
      if (name) return entities[name]

      const point = decimal ? Number(decimal) : parseInt(hex ?? '', 16)

      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match
    },
  )
}

function tokenText(token: Token): string {
  if (!('text' in token)) return ''

  // Only plain text carries entities. Code spans and escapes stay as written.
  return token.type === 'text' ? decodeEntities(token.text) : token.text
}

function inlineText(tokens: Token[]): string {
  return tokens
    .map((token) => {
      if (token.type === 'br') return '\n'
      if ('tokens' in token && token.tokens) return inlineText(token.tokens)

      return tokenText(token)
    })
    .join('')
}

function blockText(tokens: Token[]): string {
  let result = ''

  for (const token of tokens) {
    if (token.type === 'space') {
      result += token.raw
      continue
    }

    let text: string

    if (token.type === 'list')
      text = token.items.map((item: Tokens.ListItem) => blockText(item.tokens)).join('\n')
    else if (token.type === 'blockquote') text = blockText(token.tokens ?? [])
    else if ('tokens' in token && token.tokens) text = inlineText(token.tokens)
    else text = tokenText(token)

    if (result && !result.endsWith('\n')) result += '\n'

    result += text
  }

  return result
}

export function plainText(markdown: string): string {
  return blockText(markdownLexer.lexer(markdown)).trim()
}

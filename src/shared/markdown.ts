import { marked, type Token, type Tokens } from 'marked'

function inlineText(tokens: Token[]): string {
  return tokens
    .map((token) => {
      if (token.type === 'br') return '\n'
      if ('tokens' in token && token.tokens) return inlineText(token.tokens)
      if ('text' in token) return token.text

      return ''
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

    let text = ''

    if (token.type === 'list')
      text = token.items.map((item: Tokens.ListItem) => blockText(item.tokens)).join('\n')
    else if (token.type === 'blockquote') text = blockText(token.tokens ?? [])
    else if ('tokens' in token && token.tokens) text = inlineText(token.tokens)
    else if ('text' in token) text = token.text

    if (result && !result.endsWith('\n')) result += '\n'

    result += text
  }

  return result
}

export function plainText(markdown: string): string {
  return blockText(marked.lexer(markdown)).trim()
}

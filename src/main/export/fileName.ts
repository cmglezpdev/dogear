import type { Book } from '@shared/contracts'

// The name the save dialog suggests. A title can hold characters that a file name cannot, and a
// file name holds at most 255 bytes.
export function exportFileName({ title, format }: Pick<Book, 'title' | 'format'>): string {
  const name = title
    .replace(/[\p{Cc}/\\:*?"<>|]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+/, '')

  let short = ''

  for (const letter of name) {
    if (Buffer.byteLength(short + letter) > 200) break

    short += letter
  }

  return `${short.trim() || 'Book'}.${format}`
}

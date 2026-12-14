import type { HighlightColor } from '@/data/highlights'

interface TextPart {
  node: Text
  start: number
  end: number
}

export function markableText(range: Range): TextPart[] {
  const parts: TextPart[] = []
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)

  // A walker never returns its own root, which is the text node when a range stays inside one.
  for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
    if (!(node instanceof Text) || !range.intersectsNode(node) || !node.data.trim()) continue
    if (node.parentElement?.closest('[data-unmarkable]')) continue

    const start = node === range.startContainer ? range.startOffset : 0
    const end = node === range.endContainer ? range.endOffset : node.length

    if (end > start) parts.push({ node, start, end })
  }

  return parts
}

export function markText(parts: TextPart[], color: HighlightColor, noteId: string): void {
  const marks = parts.map(({ node, start, end }) => {
    node.splitText(end)

    const covered = node.splitText(start)
    const mark = document.createElement('mark')

    mark.dataset.color = color
    mark.dataset.noteId = noteId
    covered.replaceWith(mark)
    mark.append(covered)

    return mark
  })

  // Lay the marks out before they are seen, so the marker sweeps over them.
  void document.body.offsetWidth

  for (const mark of marks) mark.classList.add('is-seen')
}

export function showMarks(noteId: string): void {
  const marks = document.querySelectorAll<HTMLElement>(`mark[data-note-id="${CSS.escape(noteId)}"]`)

  marks[0]?.scrollIntoView({ block: 'center' })

  for (const mark of marks) {
    mark.classList.remove('is-found')
    // A reflow between the two restarts the animation.
    void mark.offsetWidth
    mark.classList.add('is-found')
  }
}

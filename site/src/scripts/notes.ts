import type { Note } from '@/data/highlights'
import { clickedButton, query } from '@/scripts/dom'
import { showMarks } from '@/scripts/marks'

const longestQuote = 92

export function startNotes(): void {
  query('[data-notes]', HTMLElement).addEventListener('click', (event) => {
    const noteId = clickedButton(event, '[data-note-id]')?.dataset.noteId

    if (noteId) showMarks(noteId)
  })
}

export function addNote({ id, color, quote, comment }: Note): void {
  const list = query('[data-notes]', HTMLElement)
  const { content } = query('[data-note-template]', HTMLTemplateElement)
  const button = query('button', HTMLButtonElement, document.importNode(content, true))

  button.dataset.noteId = id
  button.dataset.color = color
  button.classList.add('animate-drop')

  query('[data-quote]', HTMLElement, button).textContent =
    quote.length > longestQuote ? `${quote.slice(0, longestQuote - 2).trim()}…` : quote

  query('[data-comment]', HTMLElement, button).textContent = comment
  list.prepend(button)
  query('[data-note-count]', HTMLElement).textContent = String(list.childElementCount)
}

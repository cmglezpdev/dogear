import { highlights, type HighlightColor } from '@/data/highlights'
import { clamp, clickedButton, query } from '@/scripts/dom'
import { markableText, markText } from '@/scripts/marks'
import { addNote } from '@/scripts/notes'

const textGap = 12
const sideGap = 15
const edgeGap = 8

const settleTime = 200

// The text to highlight, kept because the comment field takes the document's selection.
interface Selected {
  range: Range
  quote: string
}

export function startPopover(): void {
  const book = query('[data-book]', HTMLElement)
  const popover = query('[data-popover]', HTMLElement)
  const comment = query('[data-comment-field]', HTMLInputElement, popover)

  let selected: Selected | null = null
  let pressing = false
  let settling = 0
  let added = 0

  const isUsed = () => popover.contains(document.activeElement)

  const close = () => {
    selected = null
    delete popover.dataset.open
  }

  const update = () => {
    if (isUsed()) return

    const next = readSelection(book)

    if (!next) return close()

    if (!selected) comment.value = ''

    selected = next
    popover.dataset.open = ''
    place(popover, next.range)
  }

  const highlight = (color: HighlightColor) => {
    if (!selected) return

    const { range, quote } = selected
    const id = `added-${++added}`

    markText(markableText(range), color, id)
    addNote({ id, color, quote, comment: comment.value.trim() || 'Your mark' })
    getSelection()?.removeAllRanges()
    close()
  }

  // Open and close with the selection

  document.addEventListener('pointerdown', (event) => {
    pressing = !(event.target instanceof Node && popover.contains(event.target))
  })

  document.addEventListener('pointerup', () => {
    if (!pressing) return

    pressing = false
    // The browser clears a clicked selection after this event.
    setTimeout(update)
  })

  document.addEventListener('pointercancel', () => {
    pressing = false
  })

  document.addEventListener('selectionchange', () => {
    clearTimeout(settling)

    if (!pressing) settling = window.setTimeout(update, settleTime)
  })

  document.addEventListener('keydown', (event) => {
    if (!selected) return
    if (event.key === 'Escape') close()

    // The popover is last in the document, so take the reader there from the selected text.
    if (event.key === 'Tab' && !event.shiftKey && !isUsed()) {
      event.preventDefault()
      query('button', HTMLButtonElement, popover).focus()
    }
  })

  // Choose

  popover.addEventListener('mousedown', (event) => {
    // A press on a colour must not clear the selection.
    if (event.target !== comment) event.preventDefault()
  })

  popover.addEventListener('click', (event) => {
    const button = clickedButton(event, '[data-color]')
    const chosen = highlights.find(({ color }) => color === button?.dataset.color)

    if (chosen) highlight(chosen.color)
  })

  comment.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) highlight('yellow')
  })
}

function readSelection(book: HTMLElement): Selected | null {
  const selection = getSelection()

  if (!selection?.rangeCount || selection.isCollapsed) return null

  const range = selection.getRangeAt(0).cloneRange()
  const quote = selection.toString().replace(/\s+/g, ' ').trim()

  if (quote.length < 2 || !book.contains(range.commonAncestorContainer)) return null

  return markableText(range).length ? { range, quote } : null
}

function place(popover: HTMLElement, range: Range): void {
  const text = range.getBoundingClientRect()
  const { offsetWidth: width, offsetHeight: height } = popover
  const { clientWidth, clientHeight } = document.documentElement

  const left = clamp(
    text.left + (text.width - width) / 2,
    sideGap,
    Math.max(sideGap, clientWidth - width - sideGap),
  )

  const above = text.top - height - textGap
  const below = clamp(text.bottom + textGap, edgeGap, clientHeight - height - edgeGap)

  popover.style.left = `${left + scrollX}px`
  popover.style.top = `${(above < edgeGap ? below : above) + scrollY}px`
}

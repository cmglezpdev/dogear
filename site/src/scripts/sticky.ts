import { query } from '@/scripts/dom'

export function startSticky(): void {
  const note = query('[data-sticky]', HTMLElement)
  let x = 0
  let y = 0
  let grabbed: { x: number; y: number } | null = null

  note.addEventListener('pointerdown', (event) => {
    grabbed = { x: event.clientX - x, y: event.clientY - y }
    note.setPointerCapture(event.pointerId)
  })

  note.addEventListener('pointermove', (event) => {
    if (!grabbed) return

    x = event.clientX - grabbed.x
    y = event.clientY - grabbed.y
    note.style.translate = `${x}px ${y}px`
  })

  // This also ends a drag the browser cancels.
  note.addEventListener('lostpointercapture', () => {
    grabbed = null
  })
}

import { flushSync } from 'react-dom'
import type { Locator } from '@shared/contracts'

// Which edge of the cover is the hinge. An odd PDF page is a right-hand page, so the cover
// hinges on its left edge; an even page is a left-hand page and mirrors it. EPUB and a book with
// no saved position count as a right-hand page.
export type Hinge = 'left' | 'right'

export interface BookTransition {
  direction: 'open' | 'close'
  hinge: Hinge
}

export function hingeOf(locator: Locator | null): Hinge {
  return locator?.kind === 'pdf' && locator.page % 2 === 0 ? 'right' : 'left'
}

// Tells style.css the direction and the hinge through view transition types, which
// `:root:active-view-transition-type(...)` reads.
export function transition(update: () => void, { direction, hinge }: BookTransition): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) update()
  else
    document.startViewTransition({
      update: () => flushSync(update),
      types: [direction, `hinge-${hinge}`],
    })
}

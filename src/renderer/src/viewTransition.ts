import { flushSync } from 'react-dom'

export function transition(update: () => void): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) update()
  else document.startViewTransition(() => flushSync(update))
}

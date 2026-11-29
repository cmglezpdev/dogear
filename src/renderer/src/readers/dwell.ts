import { useEffect, useRef } from 'react'

// A page counts as read once it has stayed the current page this long. Jumping through a book
// with go-to-page or the table of contents never lets the pages in between reach it.
export const DWELL_MS = 3000

// Calls `onRead(page)` after `page` has been current for `delay` ms with the window visible.
// A new page, a null page or a hidden window cancels the wait and starts it over.
export function useDwell(
  page: number | null,
  onRead: (page: number) => void,
  delay = DWELL_MS,
): void {
  const callback = useRef(onRead)

  callback.current = onRead

  useEffect(() => {
    if (page === null) return

    let timer: ReturnType<typeof setTimeout> | undefined

    const wait = (): void => {
      clearTimeout(timer)
      if (document.visibilityState === 'visible')
        timer = setTimeout(() => callback.current(page), delay)
    }

    wait()
    document.addEventListener('visibilitychange', wait)

    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wait)
    }
  }, [page, delay])
}

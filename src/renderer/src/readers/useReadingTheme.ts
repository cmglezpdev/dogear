import { useEffect, useState } from 'react'
import type { ReadingTheme } from '@shared/contracts'
import { resolveReadingTheme, type ResolvedReadingTheme } from './themes'

const query = '(prefers-color-scheme: dark)'

// The reading theme to draw with. `auto` follows prefers-color-scheme, which main sets from the app theme.
export function useReadingTheme(setting: ReadingTheme): ResolvedReadingTheme {
  const [prefersDark, setPrefersDark] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const media = window.matchMedia(query)
    const update = (): void => setPrefersDark(media.matches)

    update()
    media.addEventListener('change', update)

    return () => media.removeEventListener('change', update)
  }, [])

  return resolveReadingTheme(setting, prefersDark)
}

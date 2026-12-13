import type { Shortcut } from '@shared/contracts'

type Keys = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>

export function shortcutOf(event: Keys): string | null {
  // `key` follows the keyboard layout. With Option held macOS reports another character or `Dead`,
  // so `code` names the key then.
  const key = /^[a-z0-9]$/i.test(event.key) ? event.key : event.code.replace(/^(Key|Digit)/, '')

  if (!/^([a-z0-9]|F([1-9]|1[0-2]))$/i.test(key)) return null

  return [
    event.ctrlKey && 'Ctrl',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
    event.metaKey && 'Meta',
    key.toUpperCase(),
  ]
    .filter(Boolean)
    .join('+')
}

const glyphs: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' }

export const shortcutText = (shortcut: Shortcut): string =>
  shortcut
    .split('+')
    .map((part) => glyphs[part] ?? part)
    .join('')

// An element in an EPUB section belongs to another window, so `instanceof Element` is false for it.
export const isTyping = (target: EventTarget | null): boolean =>
  target !== null &&
  'closest' in target &&
  typeof target.closest === 'function' &&
  target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !==
    null

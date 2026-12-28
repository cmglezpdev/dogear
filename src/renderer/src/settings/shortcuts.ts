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

export const shortcutText = (shortcut: Shortcut, platform: NodeJS.Platform): string =>
  platform === 'darwin'
    ? shortcut
        .split('+')
        .map((part) => glyphs[part] ?? part)
        .join('')
    : shortcut.replace('Meta', 'Win')

// Combinations that only Windows and Linux use: closing the window, and Electron's default menu.
// The recorder alone refuses them. `ShortcutSchema` also reads the stored settings, which would
// all fall back to the defaults if it refused a shortcut that a reader has already saved.
export const isTakenOffMac = (shortcut: string, platform: NodeJS.Platform): boolean =>
  platform !== 'darwin' && ['Alt+F4', 'F11', 'Ctrl+Y', 'Ctrl+Shift+I'].includes(shortcut)

// An element in an EPUB section belongs to another window, so `instanceof Element` is false for it.
export const isTyping = (target: EventTarget | null): boolean =>
  target !== null &&
  'closest' in target &&
  typeof target.closest === 'function' &&
  target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !==
    null

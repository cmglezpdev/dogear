import { expect, test } from 'vitest'
import { ShortcutSchema } from '@shared/contracts'
import { isTakenOffMac, shortcutOf, shortcutText } from '@/settings/shortcuts'

const press = (
  key: string,
  code: string,
  held: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {},
): string | null =>
  shortcutOf({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held })

test('a keydown gives its key with the modifiers in one order', () => {
  expect(press('s', 'KeyS')).toBe('S')
  expect(press('S', 'KeyS', { shiftKey: true })).toBe('Shift+S')
  expect(press('F12', 'F12', { altKey: true })).toBe('Alt+F12')

  expect(press('b', 'KeyB', { metaKey: true, shiftKey: true, altKey: true, ctrlKey: true })).toBe(
    'Ctrl+Alt+Shift+Meta+B',
  )
})

test('the key follows the keyboard layout, and the numpad gives digits', () => {
  // AZERTY prints A on the key that QWERTY calls Q.
  expect(press('a', 'KeyQ')).toBe('A')
  expect(press('7', 'Numpad7')).toBe('7')
})

test('a character that Option or Shift changed falls back to the physical key', () => {
  expect(press('ß', 'KeyS', { altKey: true })).toBe('Alt+S')
  expect(press('Dead', 'KeyN', { altKey: true })).toBe('Alt+N')
  expect(press('¡', 'Digit1', { altKey: true })).toBe('Alt+1')
  expect(press('!', 'Digit1', { shiftKey: true })).toBe('Shift+1')
})

test('a key that is not a letter, a digit or F1-F12 gives no shortcut', () => {
  expect(press('Alt', 'AltLeft', { altKey: true })).toBeNull()
  expect(press('ArrowRight', 'ArrowRight')).toBeNull()
  expect(press(' ', 'Space')).toBeNull()
  expect(press(';', 'Semicolon')).toBeNull()
  expect(press('F13', 'F13')).toBeNull()
})

test('a shortcut shows as glyphs on macOS and as key names elsewhere', () => {
  const shown = (shortcut: string): string[] =>
    (['darwin', 'win32', 'linux'] as const).map((platform) =>
      shortcutText(ShortcutSchema.parse(shortcut), platform),
    )

  expect(shown('Alt+S')).toEqual(['⌥S', 'Alt+S', 'Alt+S'])
  expect(shown('Ctrl+Shift+G')).toEqual(['⌃⇧G', 'Ctrl+Shift+G', 'Ctrl+Shift+G'])

  expect(shown('Ctrl+Alt+Shift+Meta+S')).toEqual([
    '⌃⌥⇧⌘S',
    'Ctrl+Alt+Shift+Win+S',
    'Ctrl+Alt+Shift+Win+S',
  ])

  expect(shown('F5')).toEqual(['F5', 'F5', 'F5'])
})

test('a combination that only Windows and Linux use stays free on macOS and in stored settings', () => {
  for (const shortcut of ['Alt+F4', 'F11', 'Ctrl+Y', 'Ctrl+Shift+I']) {
    expect(isTakenOffMac(shortcut, 'win32'), shortcut).toBe(true)
    expect(isTakenOffMac(shortcut, 'darwin'), shortcut).toBe(false)
    expect(ShortcutSchema.safeParse(shortcut).success, shortcut).toBe(true)
  }

  expect(isTakenOffMac('Alt+S', 'win32')).toBe(false)
})

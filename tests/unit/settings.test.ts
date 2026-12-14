import { afterEach, beforeEach, expect, test } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LibraryDatabase, migrations } from '@main/database'
import {
  AppColorSchema,
  BookIdSchema,
  SettingsSchema,
  ShortcutSchema,
  TimerShortcutsSchema,
  defaultSettings,
  type Settings,
} from '@shared/contracts'

let directory: string
let path: string
let db: LibraryDatabase

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-settings-'))
  path = join(directory, 'dogear.db')
  db = new LibraryDatabase(path)
})

afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})

const changed: Settings = {
  appTheme: 'dark',
  appColor: 'rose',
  readingTheme: 'sepia',
  readingContrast: 0.6,
  readingBrightness: 0.35,
  epub: { font: 'sans', fontSize: 24, lineHeight: 1.5, margins: 'wide' },
  timerShortcuts: TimerShortcutsSchema.parse({
    start: 'F5',
    pause: 'F5',
    complete: 'Ctrl+1',
    discard: 'F8',
  }),
  translation: {
    language: 'Spanish',
    provider: 'openai',
    choices: {
      openai: { model: 'gpt-6.1-sol', effort: 'low' },
      custom: { model: 'llama-4', effort: null },
    },
  },
}

test('an empty record parses to the defaults that reproduce the original look', () => {
  expect(SettingsSchema.parse({})).toEqual(defaultSettings)

  expect(defaultSettings).toEqual({
    appTheme: 'system',
    appColor: 'olive',
    readingTheme: 'auto',
    readingContrast: 1,
    readingBrightness: 1,
    epub: { font: 'serif', fontSize: 19, lineHeight: 1.85, margins: 'medium' },
    timerShortcuts: { start: 'Alt+S', pause: 'Alt+P', complete: 'Alt+C', discard: null },
    translation: { language: null, provider: 'gateway', choices: {} },
  })
})

test('a record written before a later field existed still parses', () => {
  expect(SettingsSchema.parse({ appTheme: 'dark', epub: { fontSize: 22 } })).toEqual({
    ...defaultSettings,
    appTheme: 'dark',
    epub: { ...defaultSettings.epub, fontSize: 22 },
  })

  expect(SettingsSchema.parse({ timerShortcuts: { pause: 'Alt+S' } }).timerShortcuts).toEqual({
    start: 'Alt+S',
    pause: 'Alt+S',
    complete: 'Alt+C',
    discard: null,
  })
})

test('every app colour the schema names parses and an old record gets the original look', () => {
  for (const appColor of AppColorSchema.options)
    expect(SettingsSchema.parse({ appColor }).appColor).toBe(appColor)

  const old = SettingsSchema.parse({ appTheme: 'dark', readingTheme: 'sepia', epub: {} })

  expect(old).toMatchObject({ appColor: 'olive', readingContrast: 1, readingBrightness: 1 })
})

test('settings reject unknown fields and out-of-range values', () => {
  const invalid: unknown[] = [
    { appTheme: 'blue' },
    { readingTheme: 'neon' },
    { appColor: 'magenta' },
    { readingContrast: -0.1 },
    { readingContrast: 1.1 },
    { readingBrightness: -0.1 },
    { readingBrightness: 1.1 },
    { readingBrightness: '0.5' },
    { extra: true },
    { epub: { font: 'comic' } },
    { epub: { fontSize: 11 } },
    { epub: { fontSize: 33 } },
    { epub: { fontSize: 19.5 } },
    { epub: { lineHeight: 1.1 } },
    { epub: { lineHeight: 2.5 } },
    { epub: { margins: 'huge' } },
    { epub: { extra: 1 } },
    { timerShortcuts: { start: 'Option+S' } },
    { timerShortcuts: { complete: 'Alt+S' } },
    { timerShortcuts: { complete: 'Alt+P' } },
    { timerShortcuts: { discard: 'Alt+S' } },
    { timerShortcuts: { discard: 'Alt+P' } },
    { timerShortcuts: { discard: 'Alt+C' } },
    { timerShortcuts: { start: null } },
    { timerShortcuts: { stop: 'Alt+T' } },
    { translation: { provider: 'groq' } },
    { translation: { key: 'sk-secret-4f9c' } },
    { translation: { language: '' } },
    { translation: { language: 'a'.repeat(61) } },
    { translation: { choices: { groq: { model: 'llama-4', effort: null } } } },
    { translation: { choices: { openai: { model: 'gpt-6-luna' } } } },
    { translation: { choices: { openai: { model: 'gpt-6-luna', effort: 'instant' } } } },
    { translation: { choices: { openai: { model: 'gpt 6 luna', effort: null } } } },
    { translation: { choices: { openai: { model: 'a'.repeat(201), effort: null } } } },
  ]

  for (const value of invalid) expect(SettingsSchema.safeParse(value).success).toBe(false)
})

test('a shortcut has one spelling: modifiers in order, then a letter, a digit or F1-F12', () => {
  for (const value of [
    'S',
    '7',
    'F1',
    'F12',
    'Alt+S',
    'Ctrl+Alt+Shift+Meta+B',
    'Meta+1',
    'Ctrl+F10',
  ])
    expect(ShortcutSchema.safeParse(value).success, value).toBe(true)

  for (const value of ['', 's', 'Alt+', 'Alt', 'Alt+ß', 'F13', 'F0', '10', 'Enter', 'Shift+Alt+S'])
    expect(ShortcutSchema.safeParse(value).success, value).toBe(false)
})

test('a shortcut that macOS, the app menu or the PDF zoom uses is rejected', () => {
  const reserved = [
    ...['A', 'C', 'V', 'X', 'Z', 'Q', 'W', 'H', 'M', 'R', 'F', '0'].flatMap((key) => [
      `Meta+${key}`,
      `Ctrl+${key}`,
    ]),
    'Shift+Meta+Z',
    'Alt+Shift+Meta+V',
    'Ctrl+Meta+F',
    'Alt+Meta+I',
  ]

  for (const value of reserved) expect(ShortcutSchema.safeParse(value).success, value).toBe(false)

  for (const value of ['Alt+C', 'Shift+A', 'Alt+0', 'Meta+I'])
    expect(ShortcutSchema.safeParse(value).success, value).toBe(true)
})

test('a fresh database has the defaults', () => {
  expect(db.settings()).toEqual(defaultSettings)
})

test('settings round-trip across a restart and repeating a save converges', () => {
  expect(db.saveSettings(changed)).toEqual(changed)
  expect(db.saveSettings(changed)).toEqual(changed)
  expect(db.settings()).toEqual(changed)

  db.close()
  db = new LibraryDatabase(path)
  expect(db.settings()).toEqual(changed)

  const raw = new DatabaseSync(path)

  try {
    expect(raw.prepare('SELECT count(*) AS count FROM settings').get()?.count).toBe(1)
  } finally {
    raw.close()
  }

  expect(db.saveSettings(defaultSettings)).toEqual(defaultSettings)
  expect(db.settings()).toEqual(defaultSettings)
})

test('saving an invalid record stores nothing', () => {
  db.saveSettings(changed)

  expect(() => db.saveSettings({ ...changed, appTheme: 'blue' } as unknown as Settings)).toThrow()
  expect(db.settings()).toEqual(changed)
})

test('corrupt or outdated JSON gives the defaults', () => {
  const raw = new DatabaseSync(path)

  try {
    for (const value of ['not json', '{"appTheme":"blue"}', '[]', 'null']) {
      raw.prepare('INSERT OR REPLACE INTO settings (id, value) VALUES (1, ?)').run(value)
      expect(db.settings()).toEqual(defaultSettings)
    }
  } finally {
    raw.close()
  }
})

test('migration 6 preserves milestone 5 books and annotations', async () => {
  const old = join(directory, 'm5.db')
  const legacy = new DatabaseSync(old)
  const id = BookIdSchema.parse('b'.repeat(64))

  for (const migration of migrations.slice(0, 5)) legacy.exec(migration)
  legacy.exec('PRAGMA user_version = 5')

  legacy
    .prepare(
      "INSERT INTO books (id,format,title,file_name,added_at,progress,total_pages) VALUES (?, 'pdf', 'Previous book', 'old.pdf', '2026-01-01', 0.5, 8)",
    )
    .run(id)

  legacy
    .prepare(
      "INSERT INTO annotations (id,book_id,locator,color,body,mark,created_at,updated_at) VALUES ('7e0f2f84-6d6f-4d54-9a3d-0d5a3a3f2c11', ?, '{\"kind\":\"pdf\",\"page\":2}', 'blue', 'kept', '{\"type\":\"note\"}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
    )
    .run(id)

  legacy.close()
  const upgraded = new LibraryDatabase(old)

  try {
    expect(upgraded.require(id)).toMatchObject({ title: 'Previous book', progress: 0.5 })
    expect(upgraded.listAnnotations(id)).toMatchObject([{ body: 'kept', color: 'blue' }])
    expect(upgraded.settings()).toEqual(defaultSettings)
  } finally {
    upgraded.close()
  }

  const raw = new DatabaseSync(old)

  try {
    expect(raw.prepare('PRAGMA user_version').get()?.user_version).toBe(migrations.length)
    expect(() => raw.prepare('INSERT INTO settings (id, value) VALUES (2, ?)').run('{}')).toThrow()
  } finally {
    raw.close()
  }
})

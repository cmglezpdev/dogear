import { afterEach, beforeEach, expect, test } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { clockFromEnv, localDay, type Clock } from '@main/clock'
import { LibraryDatabase, migrations } from '@main/database'
import { Library } from '@main/library'
import {
  DaySchema,
  PageVisitSchema,
  ReadingSessionSchema,
  type BookId,
  type Day,
} from '@shared/contracts'
import { formatDuration } from '@shared/format'
import { addDays, buildHeatmap, computeStreaks, heatLevel, heatmapStart } from '@shared/stats'

const day = (value: string): Day => DaySchema.parse(value)

// A clock the test moves by hand. Months are 1-based here.
function manualClock(
  year: number,
  month: number,
  date: number,
  hour = 12,
): Clock & { set(year: number, month: number, date: number, hour?: number): void } {
  let current = new Date(year, month - 1, date, hour)

  return {
    now: () => current,
    set: (y, m, d, h = 12) => {
      current = new Date(y, m - 1, d, h)
    },
  }
}

let directory: string
let clock: ReturnType<typeof manualClock>
let db: LibraryDatabase
let pdf: BookId
let epub: BookId

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-reading-'))
  clock = manualClock(2026, 3, 20)
  db = new LibraryDatabase(join(directory, 'dogear.db'), clock)
  const library = new Library(db, directory)

  pdf = (await library.importFile(resolve('tests/fixtures/walk.pdf'))).id
  epub = (await library.importFile(resolve('tests/fixtures/garden.epub'))).id
})

afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})

function readOn(
  month: number,
  date: number,
  options: { pages?: number[]; seconds?: number } = {},
): void {
  clock.set(2026, month, date)
  for (const page of options.pages ?? []) db.reading.recordPageVisit({ book_id: pdf, page })
  if (options.seconds)
    db.reading.saveSession({
      id: randomUUID(),
      book_id: pdf,
      mode: 'stopwatch',
      seconds: options.seconds,
      started_ms_ago: options.seconds * 1000,
    })
}

test('migration 3 applies on top of a milestone 2 database and keeps books, progress and annotations', () => {
  const path = join(directory, 'm2.db')
  const old = new DatabaseSync(path)

  old.exec('PRAGMA foreign_keys = ON')
  for (const migration of migrations.slice(0, 2)) old.exec(migration)
  old.exec('PRAGMA user_version = 2')
  const id = 'c'.repeat(64)

  old
    .prepare(
      `INSERT INTO books (id,format,title,author,file_name,added_at,last_opened_at,locator,progress,total_pages)
    VALUES (?, 'pdf', 'Viejo', 'Autora', 'viejo.pdf', '2026-01-01T00:00:00.000Z', NULL, '{"kind":"pdf","page":3}', 0.25, 8)`,
    )
    .run(id)

  old
    .prepare(
      `INSERT INTO annotations (id,book_id,locator,color,body,mark,created_at,updated_at)
    VALUES (?, ?, '{"kind":"pdf","page":3}', 'red', 'Texto', '{"type":"note"}', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z')`,
    )
    .run(randomUUID(), id)

  old.close()
  const upgraded = new LibraryDatabase(path, clock)

  try {
    expect(upgraded.require(id as BookId)).toMatchObject({
      title: 'Viejo',
      progress: 0.25,
      locator: { kind: 'pdf', page: 3 },
      note_count: 1,
      seconds_read: 0,
    })

    expect(upgraded.listAnnotations(id as BookId)).toHaveLength(1)
    upgraded.reading.recordPageVisit({ book_id: id as BookId, page: 3 })
    expect(upgraded.reading.stats().totals.all.pages).toBe(1)
  } finally {
    upgraded.close()
  }

  const raw = new DatabaseSync(path)

  expect(raw.prepare('PRAGMA user_version').get()?.user_version).toBe(migrations.length)
  raw.close()
})

test('a page visit is idempotent for a book, day and page, and a new day adds a row', () => {
  for (let i = 0; i < 3; i++) db.reading.recordPageVisit({ book_id: pdf, page: 2 })
  db.reading.recordPageVisit({ book_id: pdf, page: 3 })
  db.reading.recordPageVisit({ book_id: epub, page: 2 })
  expect(db.reading.stats().totals.today.pages).toBe(3)

  clock.set(2026, 3, 21)
  db.reading.recordPageVisit({ book_id: pdf, page: 2 })
  const stats = db.reading.stats()

  expect(stats.totals.all.pages).toBe(4)
  expect(stats.totals.today.pages).toBe(1)

  expect(stats.heatmap).toEqual([
    { day: '2026-03-20', pages: 3, seconds: 0 },
    { day: '2026-03-21', pages: 1, seconds: 0 },
  ])
})

test('main computes the day, rejects pages outside a PDF and unknown books, and ignores a day from the renderer', () => {
  expect(() => db.reading.recordPageVisit({ book_id: pdf, page: 99 })).toThrow('Page')

  expect(() => db.reading.recordPageVisit({ book_id: 'd'.repeat(64) as BookId, page: 1 })).toThrow(
    'Book',
  )

  expect(PageVisitSchema.safeParse({ book_id: pdf, page: 1, day: '2020-01-01' }).success).toBe(
    false,
  )

  expect(PageVisitSchema.safeParse({ book_id: pdf, page: 0 }).success).toBe(false)
  db.reading.recordPageVisit({ book_id: epub, page: 40 })
  expect(db.reading.stats().heatmap[0].day).toBe('2026-03-20')
})

test('saving a session again converges on one row and never loses seconds', () => {
  const id = randomUUID()

  const session = {
    id,
    book_id: pdf,
    mode: 'stopwatch',
    seconds: 15,
    started_ms_ago: 60_000,
  } as const

  db.reading.saveSession(session)
  db.reading.saveSession(session)
  db.reading.saveSession({ ...session, seconds: 30 })
  db.reading.saveSession({ ...session, seconds: 20 })
  db.reading.saveSession({ ...session, seconds: 45 })

  const raw = new DatabaseSync(join(directory, 'dogear.db'))

  expect(
    raw.prepare('SELECT count(*) AS n, max(seconds) AS seconds FROM reading_sessions').get(),
  ).toMatchObject({ n: 1, seconds: 45 })

  raw.close()

  expect(db.reading.stats().totals.all.seconds).toBe(45)
  expect(db.require(pdf).seconds_read).toBe(45)

  expect(() =>
    db.reading.saveSession({
      id,
      book_id: epub,
      mode: 'stopwatch',
      seconds: 50,
      started_ms_ago: 60_000,
    }),
  ).toThrow('session')

  expect(() =>
    db.reading.saveSession({
      id,
      book_id: pdf,
      mode: 'countdown',
      target_seconds: 60,
      seconds: 50,
      started_ms_ago: 60_000,
    }),
  ).toThrow('session')
})

test('discarding deletes only that session, and repeating it changes nothing', () => {
  const session = {
    id: randomUUID(),
    book_id: pdf,
    mode: 'stopwatch',
    seconds: 15,
    started_ms_ago: 60_000,
  } as const

  db.reading.saveSession(session)
  db.reading.saveSession({ ...session, id: randomUUID(), seconds: 40 })

  db.reading.discardSession(session.id)
  db.reading.discardSession(session.id)
  expect(db.require(pdf).seconds_read).toBe(40)

  // The same session can be stored again, which is what Undo does.
  db.reading.saveSession(session)
  expect(db.require(pdf).seconds_read).toBe(55)
})

test('a discarded session that is saved again keeps the start it was stored with', () => {
  const session = {
    id: randomUUID(),
    book_id: pdf,
    mode: 'stopwatch',
    seconds: 2,
    started_ms_ago: 2000,
  } as const

  // Stored at midnight, so it started on the 19th.
  clock.set(2026, 3, 20, 0)
  db.reading.saveSession(session)
  const stored = db.reading.stats().heatmap

  expect(stored).toEqual([{ day: '2026-03-19', pages: 0, seconds: 2 }])

  // The save after Undo reaches main late, so its own start would fall on the 20th.
  db.reading.discardSession(session.id)
  clock.set(2026, 3, 20, 1)
  db.reading.saveSession(session)
  expect(db.reading.stats().heatmap).toEqual(stored)
})

test('a session belongs to the day it started even when saved after midnight', () => {
  clock.set(2026, 3, 20, 23)
  const id = randomUUID()

  db.reading.saveSession({
    id,
    book_id: pdf,
    mode: 'stopwatch',
    seconds: 600,
    started_ms_ago: 600_000,
  })

  clock.set(2026, 3, 21, 0)

  db.reading.saveSession({
    id,
    book_id: pdf,
    mode: 'stopwatch',
    seconds: 4000,
    started_ms_ago: 4_000_000,
  })

  expect(db.reading.stats().heatmap).toEqual([{ day: '2026-03-20', pages: 0, seconds: 4000 }])
})

test('the first save places the start by the time since it, not by the seconds read', () => {
  // A 25 minute countdown started at 23:50 and ended while the laptop slept. It is first saved
  // at 08:00 the next day, with 25 minutes read and 8 h 10 min since the start.
  clock.set(2026, 3, 21, 8)

  db.reading.saveSession({
    id: randomUUID(),
    book_id: pdf,
    mode: 'countdown',
    target_seconds: 1500,
    seconds: 1500,
    started_ms_ago: (8 * 60 + 10) * 60_000,
  })

  // A stopwatch paused in its first second at 23:59:50, resumed after midnight and saved at 08:00.
  db.reading.saveSession({
    id: randomUUID(),
    book_id: pdf,
    mode: 'stopwatch',
    seconds: 20,
    started_ms_ago: 8 * 3_600_000 + 10_000,
  })

  expect(db.reading.stats().heatmap).toEqual([{ day: '2026-03-20', pages: 0, seconds: 1520 }])
})

test('a session cannot claim more reading than the time since it started', () => {
  const base = { id: randomUUID(), book_id: pdf, mode: 'stopwatch', seconds: 10 }

  expect(ReadingSessionSchema.safeParse({ ...base, started_ms_ago: 10_000 }).success).toBe(true)
  expect(ReadingSessionSchema.safeParse({ ...base, started_ms_ago: 9_999 }).success).toBe(false)
  expect(ReadingSessionSchema.safeParse({ ...base, started_ms_ago: -1 }).success).toBe(false)
  expect(ReadingSessionSchema.safeParse(base).success).toBe(false)

  expect(
    ReadingSessionSchema.safeParse({ ...base, started_ms_ago: 10_000, started_at: '2020-01-01' })
      .success,
  ).toBe(false)
})

test('a target belongs to a countdown only, in the schema and in the table', () => {
  const base = { id: randomUUID(), book_id: pdf, seconds: 10, started_ms_ago: 10_000 }

  expect(
    ReadingSessionSchema.safeParse({ ...base, mode: 'stopwatch', target_seconds: 60 }).success,
  ).toBe(false)

  expect(ReadingSessionSchema.safeParse({ ...base, mode: 'countdown' }).success).toBe(false)

  expect(
    ReadingSessionSchema.safeParse({ ...base, mode: 'countdown', target_seconds: 5 }).success,
  ).toBe(false)

  expect(ReadingSessionSchema.safeParse({ ...base, seconds: 0, mode: 'stopwatch' }).success).toBe(
    false,
  )

  expect(
    ReadingSessionSchema.safeParse({ ...base, mode: 'countdown', target_seconds: 60 }).success,
  ).toBe(true)

  const raw = new DatabaseSync(join(directory, 'dogear.db'))

  const insert = raw.prepare(
    'INSERT INTO reading_sessions (id,book_id,day,started_at,seconds,mode,target_seconds) VALUES (?,?,?,?,?,?,?)',
  )

  const row = (mode: string, target: number | null, seconds = 10): unknown[] => [
    randomUUID(),
    pdf,
    '2026-03-20',
    '2026-03-20T10:00:00.000Z',
    seconds,
    mode,
    target,
  ]

  expect(() =>
    insert.run(
      ...(row('stopwatch', 60) as [string, string, string, string, number, string, number]),
    ),
  ).toThrow()

  expect(() =>
    insert.run(
      ...(row('countdown', null) as [string, string, string, string, number, string, null]),
    ),
  ).toThrow()

  expect(() =>
    insert.run(
      ...(row('countdown', 5) as [string, string, string, string, number, string, number]),
    ),
  ).toThrow()

  expect(() =>
    insert.run(
      ...(row('stopwatch', null, 0) as [string, string, string, string, number, string, null]),
    ),
  ).toThrow()

  raw.close()
})

test('deleting a book deletes its visits and sessions', () => {
  readOn(3, 20, { pages: [1, 2], seconds: 30 })
  const raw = new DatabaseSync(join(directory, 'dogear.db'))

  raw.exec('PRAGMA foreign_keys = ON')
  raw.prepare('DELETE FROM books WHERE id = ?').run(pdf)

  expect(
    raw
      .prepare(
        'SELECT (SELECT count(*) FROM page_visits) + (SELECT count(*) FROM reading_sessions) AS n',
      )
      .get()?.n,
  ).toBe(0)

  raw.close()
})

test('streaks over a seeded history with a gap, a run ending yesterday and a run ending two days ago', () => {
  for (const date of [1, 2, 3, 4]) readOn(3, date, { pages: [1] })

  readOn(3, 10, { seconds: 90 })
  readOn(3, 11, { seconds: 90 })
  for (const date of [15, 16, 17, 18, 19]) readOn(3, date, { pages: [(date % 8) + 1] })

  clock.set(2026, 3, 20)
  expect(db.reading.stats().streak).toEqual({ current: 5, longest: 5 })
  readOn(3, 20, { pages: [4] })
  expect(db.reading.stats().streak).toEqual({ current: 6, longest: 6 })
  clock.set(2026, 3, 21)
  expect(db.reading.stats().streak).toEqual({ current: 6, longest: 6 })
  clock.set(2026, 3, 22)
  expect(db.reading.stats().streak).toEqual({ current: 0, longest: 6 })
})

test('a streak ending two days ago is over, and a longer earlier run still counts as the longest', () => {
  for (const date of [1, 2, 3, 4, 5]) readOn(3, date, { pages: [1] })
  readOn(3, 8, { seconds: 60 })
  readOn(3, 9, { pages: [2] })

  clock.set(2026, 3, 10)
  expect(db.reading.stats().streak).toEqual({ current: 2, longest: 5 })
  clock.set(2026, 3, 11)
  expect(db.reading.stats().streak).toEqual({ current: 0, longest: 5 })
})

test('totals, heatmap window and per-book rows are derived from the facts', () => {
  readOn(3, 1, { pages: [1, 2, 3], seconds: 120 })
  readOn(3, 14, { pages: [4] })
  readOn(3, 15, { seconds: 600 })
  readOn(3, 20, { pages: [5, 6], seconds: 300 })
  db.reading.recordPageVisit({ book_id: pdf, page: 5 })
  const stats = db.reading.stats()

  expect(stats.today).toBe('2026-03-20')
  expect(stats.totals.today).toEqual({ pages: 2, seconds: 300 })
  // The week is today and the six days before it.
  expect(stats.totals.week).toEqual({ pages: 3, seconds: 900 })
  expect(stats.totals.all).toEqual({ pages: 6, seconds: 1020 })

  expect(stats.heatmap).toEqual([
    { day: '2026-03-01', pages: 3, seconds: 120 },
    { day: '2026-03-14', pages: 1, seconds: 0 },
    { day: '2026-03-15', pages: 0, seconds: 600 },
    { day: '2026-03-20', pages: 2, seconds: 300 },
  ])

  expect(stats.books.map((book) => book.id)).toEqual([pdf, epub])

  expect(stats.books[0]).toMatchObject({
    pages_read: 6,
    seconds: 1020,
    last_read: '2026-03-20',
    progress: 0,
  })

  expect(stats.books[1]).toMatchObject({ pages_read: 0, seconds: 0, last_read: null })
})

test('the heatmap window starts on the Monday 52 weeks before this week and drops older days', () => {
  expect(heatmapStart(day('2026-03-20'))).toBe('2025-03-17')
  readOn(3, 20)

  clock.set(2025, 3, 16)
  db.reading.recordPageVisit({ book_id: pdf, page: 1 })
  clock.set(2025, 3, 17)
  db.reading.recordPageVisit({ book_id: pdf, page: 2 })

  clock.set(2026, 3, 20)
  expect(db.reading.stats().heatmap).toEqual([{ day: '2025-03-17', pages: 1, seconds: 0 }])
  expect(db.reading.stats().totals.all.pages).toBe(2)
})

test('the app clock can start at a chosen instant and keeps moving', async () => {
  const real = manualClock(2026, 5, 1, 8)
  const started = clockFromEnv('2026-01-02T09:00:00', real)

  expect(localDay(started.now())).toBe('2026-01-02')
  expect(started.now().getHours()).toBe(9)

  real.set(2026, 5, 1, 10)
  expect(started.now().getHours()).toBe(11)
  expect(clockFromEnv(undefined, real)).toBe(real)
  expect(() => clockFromEnv('mañana', real)).toThrow('DOGEAR_NOW')
})

test('streak and heatmap helpers handle month, year and daylight saving boundaries', () => {
  expect(addDays(day('2026-03-01'), -1)).toBe('2026-02-28')
  expect(addDays(day('2025-12-31'), 1)).toBe('2026-01-01')
  expect(addDays(day('2026-03-28'), 3)).toBe('2026-03-31')
  expect(computeStreaks([], day('2026-03-20'))).toEqual({ current: 0, longest: 0 })

  expect(
    computeStreaks(['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-01'], day('2026-01-01')),
  ).toEqual({ current: 3, longest: 3 })

  expect(computeStreaks(['2026-03-21', '2026-03-22'], day('2026-03-20'))).toEqual({
    current: 0,
    longest: 0,
  })
})

test('the heatmap grid has 53 Monday-first weeks ending with this week, and five levels', () => {
  const today = day('2026-03-20')

  const grid = buildHeatmap(
    today,
    [
      { day: day('2026-03-20'), pages: 8, seconds: 60 },
      { day: day('2026-03-02'), pages: 2, seconds: 3000 },
    ],
    'pages',
  )

  expect(grid).toHaveLength(53)
  expect(grid.every((week) => week.length === 7)).toBe(true)
  expect(grid[0][0].day).toBe('2025-03-17')
  expect(grid[52][0].day).toBe('2026-03-16')

  expect(grid[52].filter((cell) => cell.future).map((cell) => cell.day)).toEqual([
    '2026-03-21',
    '2026-03-22',
  ])

  const filled = grid.flat().filter((cell) => cell.level > 0)

  expect(filled.map((cell) => [cell.day, cell.level])).toEqual([
    ['2026-03-02', 1],
    ['2026-03-20', 4],
  ])

  const minutes = buildHeatmap(
    today,
    [
      { day: day('2026-03-20'), pages: 8, seconds: 60 },
      { day: day('2026-03-02'), pages: 2, seconds: 3000 },
    ],
    'seconds',
  )

  expect(
    minutes
      .flat()
      .filter((cell) => cell.level > 0)
      .map((cell) => [cell.day, cell.level]),
  ).toEqual([
    ['2026-03-02', 4],
    ['2026-03-20', 1],
  ])

  expect([0, 1, 25, 26, 50, 51, 75, 76, 100].map((value) => heatLevel(value, 100))).toEqual([
    0, 1, 1, 2, 2, 3, 3, 4, 4,
  ])
})

test('durations use minutes, including for times under a minute', () => {
  expect([0, 1, 59, 60, 725, 3599, 3600, 3900, 36000].map(formatDuration)).toEqual([
    '0 min',
    '<1 min',
    '<1 min',
    '1 min',
    '12 min',
    '59 min',
    '1 h 00 min',
    '1 h 05 min',
    '10 h 00 min',
  ])
})

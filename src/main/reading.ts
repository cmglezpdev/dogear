import type { DatabaseSync } from 'node:sqlite'
import {
  BookStatsSchema,
  DayActivitySchema,
  DaySchema,
  type Day,
  type DayActivity,
  type PageVisit,
  type ReadingSession,
  type Stats,
  type Totals,
} from '@shared/contracts'
import { addDays, computeStreaks, heatmapStart } from '@shared/stats'
import { localDay, type Clock } from './clock'

// Raw reading facts and every statistic derived from them. Nothing here is stored as a total.
export class ReadingLog {
  // The stored start of each session discarded since the app opened. Undo saves the session again,
  // and a start worked out a second time could fall on the other side of midnight.
  private readonly discardedStarts = new Map<ReadingSession['id'], Date>()

  constructor(
    private readonly db: DatabaseSync,
    private readonly clock: Clock,
  ) {}

  today(): Day {
    return localDay(this.clock.now())
  }

  // Recording the same page on the same day again changes nothing.
  recordPageVisit(input: PageVisit): void {
    const book = this.db
      .prepare('SELECT format, total_pages FROM books WHERE id = ?')
      .get(input.book_id)

    if (!book) throw new Error('Book not found.')

    if (
      book.format === 'pdf' &&
      typeof book.total_pages === 'number' &&
      input.page > book.total_pages
    )
      throw new Error('Page is outside the book.')

    this.db
      .prepare('INSERT OR IGNORE INTO page_visits (book_id, day, page) VALUES (?, ?, ?)')
      .run(input.book_id, this.today(), input.page)
  }

  // The renderer saves a running session over and over. The first save fixes the start and the day;
  // later saves only move the seconds forward, so a repeated or late save cannot lose time.
  // The start is this clock minus the time the renderer says has passed since it, pauses included.
  // Subtracting the saved seconds instead would move the start past any pause or sleep.
  saveSession(input: ReadingSession): void {
    const target = input.mode === 'countdown' ? input.target_seconds : null

    const existing = this.db
      .prepare('SELECT book_id, mode, target_seconds FROM reading_sessions WHERE id = ?')
      .get(input.id)

    if (
      existing &&
      (existing.book_id !== input.book_id ||
        existing.mode !== input.mode ||
        existing.target_seconds !== target)
    )
      throw new Error('The session does not match the saved session.')

    if (!this.db.prepare('SELECT 1 FROM books WHERE id = ?').get(input.book_id))
      throw new Error('Book not found.')

    const startedAt =
      this.discardedStarts.get(input.id) ??
      new Date(this.clock.now().getTime() - input.started_ms_ago)

    this.db
      .prepare(
        `INSERT INTO reading_sessions (id, book_id, day, started_at, seconds, mode, target_seconds)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET seconds = MAX(seconds, excluded.seconds)`,
      )
      .run(
        input.id,
        input.book_id,
        localDay(startedAt),
        startedAt.toISOString(),
        input.seconds,
        input.mode,
        target,
      )
  }

  discardSession(id: ReadingSession['id']): void {
    const deleted = this.db
      .prepare('DELETE FROM reading_sessions WHERE id = ? RETURNING started_at')
      .get(id)

    if (deleted) this.discardedStarts.set(id, new Date(String(deleted.started_at)))
  }

  // Statistics

  stats(): Stats {
    const today = this.today()
    const weekStart = addDays(today, -6)

    return {
      today,
      heatmap: this.activity(heatmapStart(today), today),
      streak: computeStreaks(this.activeDays(), today),
      totals: {
        today: this.totals(today, today),
        week: this.totals(weekStart, today),
        all: this.totals(),
      },
      books: this.db
        .prepare(
          `SELECT b.id, b.title, b.format, b.progress,
          (SELECT count(*) FROM page_visits v WHERE v.book_id = b.id) AS pages_read,
          (SELECT COALESCE(SUM(seconds), 0) FROM reading_sessions s WHERE s.book_id = b.id) AS seconds,
          (SELECT max(day) FROM (SELECT day FROM page_visits WHERE book_id = b.id
            UNION ALL SELECT day FROM reading_sessions WHERE book_id = b.id)) AS last_read
        FROM books b ORDER BY last_read IS NULL, last_read DESC, b.title, b.id`,
        )
        .all()
        .map((row) => BookStatsSchema.parse(row)),
    }
  }

  // A day counts when it has at least one page visit or one saved session.
  private activeDays(): string[] {
    return this.db
      .prepare('SELECT day FROM page_visits UNION SELECT day FROM reading_sessions ORDER BY day')
      .all()
      .map((row) => DaySchema.parse(row.day))
  }

  private activity(from: Day, to: Day): DayActivity[] {
    return this.db
      .prepare(
        `SELECT day, SUM(pages) AS pages, SUM(seconds) AS seconds FROM (
        SELECT day, count(*) AS pages, 0 AS seconds FROM page_visits WHERE day BETWEEN ?1 AND ?2 GROUP BY day
        UNION ALL
        SELECT day, 0 AS pages, SUM(seconds) AS seconds FROM reading_sessions WHERE day BETWEEN ?1 AND ?2 GROUP BY day
      ) GROUP BY day ORDER BY day`,
      )
      .all(from, to)
      .map((row) => DayActivitySchema.parse(row))
  }

  private totals(from?: Day, to?: Day): Totals {
    const range = from && to ? 'WHERE day BETWEEN ?1 AND ?2' : ''
    const args = from && to ? [from, to] : []
    const pages = this.db.prepare(`SELECT count(*) AS n FROM page_visits ${range}`).get(...args)?.n

    const seconds = this.db
      .prepare(`SELECT COALESCE(SUM(seconds), 0) AS n FROM reading_sessions ${range}`)
      .get(...args)?.n

    return { pages: Number(pages), seconds: Number(seconds) }
  }
}

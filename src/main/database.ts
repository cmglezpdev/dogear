import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { systemClock, type Clock } from './clock'
import type { FoundDetails } from './details/found'
import { ReadingLog } from './reading'
import {
  AnnotationSchema,
  BookDetailsSchema,
  BookIdSchema,
  BookSchema,
  SettingsSchema,
  defaultSettings,
  type Annotation,
  type AnnotationDraft,
  type Book,
  type BookDetails,
  type BookId,
  type ReadingProgress,
  type Settings,
} from '@shared/contracts'

// What JavaScript trims. SQLite trims only spaces by itself.
const whitespace = [
  9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201,
  8202, 8232, 8233, 8239, 8287, 12288, 65279,
]

export const migrations = [
  `CREATE TABLE books (
    id TEXT PRIMARY KEY, format TEXT NOT NULL CHECK(format IN ('pdf','epub')),
    title TEXT NOT NULL, author TEXT, file_name TEXT NOT NULL, added_at TEXT NOT NULL,
    last_opened_at TEXT, locator TEXT, progress REAL NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 1),
    total_pages INTEGER CHECK(total_pages > 0)
  );`,
  `CREATE TABLE annotations (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    locator TEXT NOT NULL, color TEXT NOT NULL CHECK(color IN ('yellow','red','green','blue')),
    body TEXT NOT NULL, mark TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX annotations_book ON annotations(book_id);
  CREATE TABLE color_labels (id INTEGER PRIMARY KEY CHECK(id = 1), labels TEXT NOT NULL);
  INSERT INTO color_labels VALUES (1, '{"yellow":"Idea clave","red":"Importante","green":"Ejemplo o dato","blue":"Para revisar"}');`,
  // Raw reading facts. Totals, streaks and heatmaps are queries over these two tables.
  `CREATE TABLE page_visits (
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    day TEXT NOT NULL CHECK(day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    page INTEGER NOT NULL CHECK(page >= 1),
    PRIMARY KEY (book_id, day, page)
  ) WITHOUT ROWID;
  CREATE INDEX page_visits_day ON page_visits(day);
  CREATE TABLE reading_sessions (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    day TEXT NOT NULL CHECK(day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    started_at TEXT NOT NULL,
    seconds INTEGER NOT NULL CHECK(seconds > 0),
    mode TEXT NOT NULL CHECK(mode IN ('stopwatch','countdown')),
    target_seconds INTEGER,
    CHECK((mode = 'stopwatch' AND target_seconds IS NULL)
      OR (mode = 'countdown' AND target_seconds IS NOT NULL AND target_seconds > 0 AND seconds <= target_seconds))
  );
  CREATE INDEX reading_sessions_day ON reading_sessions(day);
  CREATE INDEX reading_sessions_book ON reading_sessions(book_id);`,
  `DROP TABLE color_labels;`,
  `ALTER TABLE books ADD COLUMN cover TEXT NOT NULL DEFAULT 'pending' CHECK(cover IN ('pending','ready','none'));`,
  // One global settings record, stored as JSON.
  `CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id = 1), value TEXT NOT NULL);`,
  // details_read = 0 marks a book whose stored file has not been read for these columns yet.
  // The first two updates make older titles and authors fit BookDetailsSchema, which had no limits.
  // SQLite counts bytes or code points and the schema counts UTF-16 units, hence the 250.
  `ALTER TABLE books ADD COLUMN description TEXT;
  ALTER TABLE books ADD COLUMN publisher TEXT;
  ALTER TABLE books ADD COLUMN published TEXT;
  ALTER TABLE books ADD COLUMN language TEXT;
  ALTER TABLE books ADD COLUMN source_url TEXT;
  ALTER TABLE books ADD COLUMN series TEXT;
  ALTER TABLE books ADD COLUMN series_number REAL;
  ALTER TABLE books ADD COLUMN isbn TEXT;
  ALTER TABLE books ADD COLUMN details_read INTEGER NOT NULL DEFAULT 0;
  UPDATE books SET title = substr(title, 1, 250) WHERE length(CAST(title AS BLOB)) > 500;
  UPDATE books SET author = substr(author, 1, 250) WHERE length(CAST(author AS BLOB)) > 500;
  UPDATE books SET title = file_name WHERE trim(title, char(${whitespace.join()})) = '';`,
]

const detailColumns = BookDetailsSchema.keyof().options

type NewBook = Omit<Book, 'note_count' | 'seconds_read' | 'cover' | keyof BookDetails> &
  Pick<BookDetails, 'title'> &
  Partial<BookDetails>

export class LibraryDatabase {
  private readonly db: DatabaseSync
  readonly reading: ReadingLog

  constructor(
    path: string,
    readonly clock: Clock = systemClock,
  ) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')

    const version = this.db.prepare('PRAGMA user_version').get()?.user_version

    if (typeof version !== 'number' || version > migrations.length)
      throw new Error('Unsupported library version.')

    for (let i = version; i < migrations.length; i++) {
      this.db.exec('BEGIN IMMEDIATE')

      try {
        this.db.exec(migrations[i])
        this.db.exec(`PRAGMA user_version = ${i + 1}`)
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    }

    this.reading = new ReadingLog(this.db, clock)
  }

  // Books

  list(): Book[] {
    return this.db
      .prepare(
        'SELECT books.*, (SELECT count(*) FROM annotations WHERE book_id = books.id) AS note_count, (SELECT COALESCE(SUM(seconds), 0) FROM reading_sessions WHERE book_id = books.id) AS seconds_read FROM books ORDER BY added_at DESC, id',
      )
      .all()
      .map(parseRow)
  }

  get(id: BookId): Book | null {
    const row = this.db
      .prepare(
        'SELECT books.*, (SELECT count(*) FROM annotations WHERE book_id = books.id) AS note_count, (SELECT COALESCE(SUM(seconds), 0) FROM reading_sessions WHERE book_id = books.id) AS seconds_read FROM books WHERE id = ?',
      )
      .get(id)

    return row ? parseRow(row) : null
  }

  insert(book: NewBook): Book {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO books (id,format,${detailColumns.join()},file_name,added_at,last_opened_at,locator,progress,total_pages,details_read) VALUES (?,?,${detailColumns.map(() => '?').join()},?,?,?,?,?,?,1)`,
      )
      .run(
        book.id,
        book.format,
        ...detailColumns.map((column) => book[column] ?? null),
        book.file_name,
        book.added_at,
        book.last_opened_at,
        book.locator ? JSON.stringify(book.locator) : null,
        book.progress,
        book.total_pages,
      )

    return this.require(book.id)
  }

  require(id: BookId): Book {
    const book = this.get(id)

    if (!book) throw new Error('Book not found.')

    return book
  }

  open(id: BookId): Book {
    this.require(id)

    this.db
      .prepare('UPDATE books SET last_opened_at = ? WHERE id = ?')
      .run(this.clock.now().toISOString(), id)

    return this.require(id)
  }

  saveDetails(id: BookId, details: BookDetails): Book {
    this.db
      .prepare(
        `UPDATE books SET ${detailColumns.map((column) => `${column} = ?`).join()}, details_read = 1 WHERE id = ?`,
      )
      .run(...detailColumns.map((column) => details[column]), id)

    return this.require(id)
  }

  hasUnreadDetails(id: BookId): boolean {
    return (
      this.db.prepare('SELECT 1 FROM books WHERE id = ? AND details_read = 0').get(id) !== undefined
    )
  }

  unreadDetails(): BookId[] {
    return this.db
      .prepare('SELECT id FROM books WHERE details_read = 0 ORDER BY added_at DESC, id')
      .all()
      .map((row) => BookIdSchema.parse(row.id))
  }

  // Never replaces a value, except a title that is only the file name. A book the reader saved
  // meanwhile has details_read = 1 and stays as it is.
  fillDetails(id: BookId, found: FoundDetails, totalPages: number | null): void {
    const { title, ...others } = found
    const { file_name } = this.require(id)
    const columns = Object.entries({ ...others, total_pages: totalPages })

    this.db
      .prepare(
        `UPDATE books SET title = CASE WHEN title = ? THEN COALESCE(?, title) ELSE title END, ${columns.map(([column]) => `${column} = COALESCE(${column}, ?)`).join()}, details_read = 1 WHERE id = ? AND details_read = 0`,
      )
      .run(titleFromFile(file_name), title, ...columns.map(([, value]) => value), id)
  }

  saveCover(id: BookId, cover: Exclude<Book['cover'], 'pending'>): Book {
    this.db.prepare("UPDATE books SET cover = ? WHERE id = ? AND cover = 'pending'").run(cover, id)

    return this.require(id)
  }

  resetCover(id: BookId): void {
    this.db.prepare("UPDATE books SET cover = 'pending' WHERE id = ? AND cover = 'ready'").run(id)
  }

  // Progress

  validateProgress(input: ReadingProgress): void {
    const book = this.require(input.id)

    if (book.format !== input.locator.kind)
      throw new Error('The position does not match the book format.')

    const total = input.totalPages ?? book.total_pages

    if (book.format === 'epub' && input.totalPages !== undefined)
      throw new Error('An EPUB has no fixed pages.')
    if (input.locator.kind === 'pdf' && total !== null && input.locator.page > total)
      throw new Error('Page is outside the book.')
  }

  save(input: ReadingProgress): void {
    this.validateProgress(input)

    const total = input.totalPages ?? this.require(input.id).total_pages

    this.db
      .prepare('UPDATE books SET locator = ?, progress = ?, total_pages = ? WHERE id = ?')
      .run(JSON.stringify(input.locator), input.progress, total, input.id)
  }

  // Annotations

  listAnnotations(bookId: BookId): Annotation[] {
    this.require(bookId)

    return this.db
      .prepare('SELECT * FROM annotations WHERE book_id = ? ORDER BY created_at, id')
      .all(bookId)
      .map((row) =>
        AnnotationSchema.parse({
          ...row,
          locator: JSON.parse(String(row.locator)),
          mark: JSON.parse(String(row.mark)),
        }),
      )
  }

  createAnnotation(input: AnnotationDraft): Annotation {
    this.validateAnnotation(input)

    const now = this.clock.now().toISOString()
    const annotation: Annotation = { ...input, id: randomUUID(), created_at: now, updated_at: now }

    this.db
      .prepare(
        'INSERT INTO annotations (id,book_id,locator,color,body,mark,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
      )
      .run(
        annotation.id,
        input.book_id,
        JSON.stringify(input.locator),
        input.color,
        input.body,
        JSON.stringify(input.mark),
        now,
        now,
      )

    return annotation
  }

  updateAnnotation(input: Annotation): Annotation {
    this.validateAnnotation(input)

    const existing = this.listAnnotations(input.book_id).find((item) => item.id === input.id)

    if (!existing) throw new Error('Note not found.')

    const annotation = {
      ...input,
      created_at: existing.created_at,
      updated_at: this.clock.now().toISOString(),
    }

    this.db
      .prepare(
        'UPDATE annotations SET locator = ?, color = ?, body = ?, mark = ?, updated_at = ? WHERE id = ? AND book_id = ?',
      )
      .run(
        JSON.stringify(input.locator),
        input.color,
        input.body,
        JSON.stringify(input.mark),
        annotation.updated_at,
        input.id,
        input.book_id,
      )

    return annotation
  }

  deleteAnnotation(bookId: BookId, id: string): void {
    this.db.prepare('DELETE FROM annotations WHERE book_id = ? AND id = ?').run(bookId, id)
  }

  private validateAnnotation(input: AnnotationDraft): void {
    const book = this.require(input.book_id)

    if (input.locator.kind !== book.format)
      throw new Error('The note does not match the book format.')
    if (
      input.locator.kind === 'pdf' &&
      book.total_pages !== null &&
      input.locator.page > book.total_pages
    )
      throw new Error('Page is outside the book.')
  }

  // Settings

  // A missing row, or JSON that no longer parses, falls back to the defaults.
  settings(): Settings {
    const row = this.db.prepare('SELECT value FROM settings WHERE id = 1').get()

    if (typeof row?.value !== 'string') return defaultSettings

    try {
      const result = SettingsSchema.safeParse(JSON.parse(row.value))

      return result.success ? result.data : defaultSettings
    } catch {
      return defaultSettings
    }
  }

  saveSettings(input: Settings): Settings {
    const settings = SettingsSchema.parse(input)

    this.db
      .prepare(
        'INSERT INTO settings (id, value) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value',
      )
      .run(JSON.stringify(settings))

    return settings
  }

  // Lifecycle

  close(): void {
    this.db.close()
  }
}

export const titleFromFile = (fileName: string): string => basename(fileName, extname(fileName))

function parseRow(row: Record<string, unknown>): Book {
  return BookSchema.parse({
    ...row,
    locator: typeof row.locator === 'string' ? JSON.parse(row.locator) : null,
  })
}

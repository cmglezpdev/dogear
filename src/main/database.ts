import { DatabaseSync } from 'node:sqlite'
import { BookSchema, type Book, type BookId, type ReadingProgress } from '../shared/contracts'

const migrations = [
  `CREATE TABLE books (
    id TEXT PRIMARY KEY, format TEXT NOT NULL CHECK(format IN ('pdf','epub')),
    title TEXT NOT NULL, author TEXT, file_name TEXT NOT NULL, added_at TEXT NOT NULL,
    last_opened_at TEXT, locator TEXT, progress REAL NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 1),
    total_pages INTEGER CHECK(total_pages > 0)
  );`,
]
export class LibraryDatabase {
  private readonly db: DatabaseSync
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    const version = this.db.prepare('PRAGMA user_version').get()?.user_version
    if (typeof version !== 'number' || version > migrations.length)
      throw new Error('Versión de biblioteca no compatible.')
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
  }
  list(): Book[] {
    return this.db.prepare('SELECT * FROM books ORDER BY added_at DESC, id').all().map(parseRow)
  }
  get(id: BookId): Book | null {
    const row = this.db.prepare('SELECT * FROM books WHERE id = ?').get(id)
    return row ? parseRow(row) : null
  }
  insert(book: Book): Book {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO books (id,format,title,author,file_name,added_at,last_opened_at,locator,progress,total_pages) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        book.id,
        book.format,
        book.title,
        book.author,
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
    if (!book) throw new Error('No se encontró el libro.')
    return book
  }
  open(id: BookId): Book {
    this.require(id)
    this.db
      .prepare('UPDATE books SET last_opened_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id)
    return this.require(id)
  }
  validateProgress(input: ReadingProgress): void {
    const book = this.require(input.id)
    if (book.format !== input.locator.kind)
      throw new Error('La posición no corresponde al formato del libro.')
    const total = input.totalPages ?? book.total_pages
    if (book.format === 'epub' && input.totalPages !== undefined)
      throw new Error('Un EPUB no tiene páginas fijas.')
    if (input.locator.kind === 'pdf' && total !== null && input.locator.page > total)
      throw new Error('Página fuera del libro.')
  }
  save(input: ReadingProgress): void {
    this.validateProgress(input)
    const total = input.totalPages ?? this.require(input.id).total_pages
    this.db
      .prepare('UPDATE books SET locator = ?, progress = ?, total_pages = ? WHERE id = ?')
      .run(JSON.stringify(input.locator), input.progress, total, input.id)
  }
  close(): void {
    this.db.close()
  }
}
function parseRow(row: Record<string, unknown>): Book {
  return BookSchema.parse({
    ...row,
    locator: typeof row.locator === 'string' ? JSON.parse(row.locator) : null,
  })
}

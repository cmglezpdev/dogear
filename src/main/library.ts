import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, realpath, writeFile, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import {
  BookIdSchema,
  type Book,
  type BookDetails,
  type BookId,
  type ExportOptions,
  type ExportResult,
  type SavedDetails,
  detailsOf,
} from '@shared/contracts'
import { selectMarks } from '@shared/exportMarks'
import { LibraryDatabase, titleFromFile } from './database'
import { readDetails, writeDetails } from './details'
import { exportEpub } from './export/epub'
import { exportPdf } from './export/pdf'

// Import and storage

export class Library {
  readonly folder: string
  private readonly coverWrites = new Map<BookId, Promise<Book>>()
  private readonly detailWrites = new Map<BookId, Promise<SavedDetails['file']>>()

  constructor(
    readonly db: LibraryDatabase,
    userData: string,
  ) {
    this.folder = join(userData, 'library')
  }

  path(id: BookId): string {
    const book = this.db.require(id)

    return join(this.folder, id, `book.${book.format}`)
  }

  coverPath(id: BookId): string {
    this.db.require(id)

    return join(this.folder, id, 'cover.jpg')
  }

  // A ready cover whose file is missing or empty goes back to pending, so the library renders it again.
  async checkCovers(): Promise<void> {
    for (const book of this.db.list()) {
      if (book.cover !== 'ready') continue

      const size = await stat(this.coverPath(book.id)).then(
        (file) => file.size,
        () => 0,
      )

      if (!size) this.db.resetCover(book.id)
    }
  }

  async saveCover(id: BookId, image: Uint8Array | null): Promise<Book> {
    const existing = this.coverWrites.get(id)

    if (existing) return existing

    const operation = this.writeCover(id, image)

    this.coverWrites.set(id, operation)

    try {
      return await operation
    } finally {
      this.coverWrites.delete(id)
    }
  }

  private async writeCover(id: BookId, image: Uint8Array | null): Promise<Book> {
    const book = this.db.require(id)

    if (book.cover !== 'pending') return book
    if (!image) return this.db.saveCover(id, 'none')

    const temporary = join(this.folder, id, `.cover-${randomUUID()}`)

    try {
      await writeFile(temporary, image, { flag: 'wx' })
      await rename(temporary, this.coverPath(id))

      return this.db.saveCover(id, 'ready')
    } finally {
      await rm(temporary, { force: true })
    }
  }

  // Details

  // The record of a book, after reading its stored copy once if it was imported before Dogear kept
  // these details. A copy that cannot be read is not tried again.
  async book(id: BookId): Promise<Book> {
    if (this.db.hasUnreadDetails(id)) {
      const bytes = await readFile(this.path(id)).catch(() => new Uint8Array())
      const { details, totalPages } = await readDetails(bytes, this.db.require(id).format)

      this.db.fillDetails(id, details, totalPages)
    }

    return this.db.require(id)
  }

  // Tells whether there was any book to read.
  async readMissingDetails(): Promise<boolean> {
    const ids = this.db.unreadDetails()

    for (const id of ids) await this.book(id)

    return ids.length > 0
  }

  // The database is the truth, so it changes first. The file follows as far as it can.
  async saveDetails(id: BookId, details: BookDetails): Promise<SavedDetails> {
    this.db.saveDetails(id, details)

    const previous = this.detailWrites.get(id)
    const write = (previous ?? Promise.resolve()).then(() => this.writeFileDetails(id))

    this.detailWrites.set(id, write)

    const file = await write

    if (this.detailWrites.get(id) === write) this.detailWrites.delete(id)

    return { book: this.db.require(id), file }
  }

  // Writes what the database holds now, so queued writes end on the last save. Never rejects.
  private async writeFileDetails(id: BookId): Promise<SavedDetails['file']> {
    try {
      const book = this.db.require(id)
      const path = this.path(id)
      const temporary = join(this.folder, id, '.book')
      const bytes = await readFile(path)
      const written = await writeDetails(bytes, book.format, detailsOf(book), this.db.clock.now())

      if (!written) return 'locked'

      if (written !== bytes) {
        await writeFile(temporary, written, { flush: true })
        await rename(temporary, path)
      }

      return 'written'
    } catch {
      return 'failed'
    }
  }

  // Import

  async importFile(source: string): Promise<Book> {
    const format = z.enum(['pdf', 'epub']).safeParse(extname(source).slice(1).toLowerCase())

    if (!format.success) throw new Error('Choose a PDF or EPUB file.')

    await mkdir(this.folder, { recursive: true })

    const temporary = join(this.folder, `.import-${randomUUID()}`)
    const hash = createHash('sha256')

    try {
      // Copy to a temporary file while hashing
      await pipeline(
        createReadStream(source),
        new Transform({
          transform(chunk, _encoding, done) {
            hash.update(chunk)
            done(null, chunk)
          },
        }),
        createWriteStream(temporary, { flags: 'wx' }),
      )

      const id = BookIdSchema.parse(hash.digest('hex'))
      const existing = this.db.get(id)

      if (existing) return existing

      const { details, totalPages } = await readDetails(await readFile(temporary), format.data)

      // Another import of the same file can finish while this one reads, and its stored copy may
      // already hold edited details.
      const imported = this.db.get(id)

      if (imported) return imported

      // Move into the library and record the book
      await mkdir(join(this.folder, id), { recursive: true })
      await rename(temporary, join(this.folder, id, `book.${format.data}`))

      const file_name = basename(source)

      return this.db.insert({
        ...details,
        id,
        format: format.data,
        title: details.title ?? (titleFromFile(file_name).trim() || file_name),
        file_name,
        added_at: this.db.clock.now().toISOString(),
        last_opened_at: null,
        locator: null,
        progress: 0,
        total_pages: totalPages,
      })
    } finally {
      await rm(temporary, { force: true })
    }
  }

  // Export

  // Writes a new file with the reader's changes. The stored copy is only read, because its bytes
  // are the book's id and every mark points into them.
  async exportBook(id: BookId, options: ExportOptions, destination: string): Promise<ExportResult> {
    const book = this.db.require(id)

    const library = await realpath(this.folder).catch(() => {
      throw new Error('The library folder is missing.')
    })

    const folder = await realpath(dirname(destination)).catch(() => {
      throw new Error('That folder no longer exists.')
    })

    if (relative(library, folder).split(sep)[0] !== '..')
      throw new Error('Choose a folder outside the Dogear library.')

    const bytes = await readFile(this.path(id)).catch(() => {
      throw new Error('The library has no file for this book.')
    })

    const input = {
      bytes,
      marks: selectMarks(this.db.listAnnotations(id), options),
      details: options.details ? { title: book.title, author: book.author } : null,
      fallbackTitle: basename(book.file_name, extname(book.file_name)),
    }

    const output = book.format === 'pdf' ? await exportPdf(input) : exportEpub(input)

    // The rename replaces a file only once the new one is complete. It also replaces a link instead
    // of writing through it, so a link to the stored book never changes the book.
    const temporary = join(folder, `.dogear-export-${randomUUID()}`)

    try {
      await writeFile(temporary, output.bytes ?? bytes, { flag: 'wx' })
      await rename(temporary, destination)
    } catch {
      await rm(temporary, { force: true }).catch(() => undefined)

      // Node's own message names the path, which the renderer never receives.
      throw new Error('Dogear cannot write to that folder, or the disk is full.')
    }

    return { status: 'saved', file_name: basename(destination), unplaced: output.unplaced }
  }
}

import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, realpath, writeFile, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { PDFDocument } from 'pdf-lib'
import { unzipSync, strFromU8 } from 'fflate'
import { z } from 'zod'
import {
  BookIdSchema,
  type Book,
  type BookId,
  type ExportOptions,
  type ExportResult,
} from '@shared/contracts'
import { selectMarks } from '@shared/exportMarks'
import { LibraryDatabase } from './database'
import { exportEpub } from './export/epub'
import { exportPdf } from './export/pdf'
import { ContainerSchema, PackageSchema, metadataText, xml } from './epubPackage'

// Import and storage

export class Library {
  readonly folder: string
  private readonly coverWrites = new Map<BookId, Promise<Book>>()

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

      const bytes = await readFile(temporary)
      let title: string | null = null
      let author: string | null = null
      let totalPages: number | null = null

      // Metadata is best effort: protected PDFs and unusual EPUB packages still open in the reader.
      try {
        if (format.data === 'pdf') {
          const pdf = await PDFDocument.load(bytes, { updateMetadata: false })

          title = pdf.getTitle()?.trim() || null
          author = pdf.getAuthor()?.trim() || null
          totalPages = pdf.getPageCount()
        } else {
          const archive = unzipSync(bytes, {
            filter: (file) => file.name === 'META-INF/container.xml' || file.name.endsWith('.opf'),
          })

          const container = archive['META-INF/container.xml']

          if (!container) throw new Error('missing container')

          const path = ContainerSchema.parse(xml.parse(strFromU8(container))).container.rootfiles
            .rootfile['@_full-path']

          const opf = archive[path]

          if (!opf) throw new Error('missing package')

          const metadata = PackageSchema.parse(xml.parse(strFromU8(opf))).package.metadata

          title = metadataText(metadata.title)
          author = metadataText(metadata.creator)
        }
      } catch {
        title = author = totalPages = null
      }

      // Move into the library and record the book
      await mkdir(join(this.folder, id), { recursive: true })
      await rename(temporary, join(this.folder, id, `book.${format.data}`))

      return this.db.insert({
        id,
        format: format.data,
        title: title ?? basename(source, extname(source)),
        author,
        file_name: basename(source),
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

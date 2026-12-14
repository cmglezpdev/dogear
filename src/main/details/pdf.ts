import {
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObjectParser,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
  type PDFObject,
} from 'pdf-lib'
import { z } from 'zod'
import type { BookDetails } from '@shared/contracts'
import { pdfDescription } from './description'
import { foundDetails, sameDetails, type DetailName, type FoundDetails } from './found'
import { readXmp, writeXmp } from './xmp'

// Reading

const InfoSchema = z.object({
  Title: z.string().optional(),
  Author: z.string().optional(),
  Subject: z.string().optional(),
})

const infoDetails = ({ Title, Author, Subject }: z.infer<typeof InfoSchema>): FoundDetails =>
  foundDetails({ title: Title, author: Author, description: pdfDescription.read(Subject) })

// PDF.js looks for its worker in this global before it looks for a file.
async function loadPdfjs(): Promise<typeof import('pdfjs-dist')> {
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')

  Object.assign(globalThis, { pdfjsWorker: worker })

  return import('pdfjs-dist/legacy/build/pdf.mjs')
}

export async function readPdf(
  bytes: Uint8Array,
): Promise<{ details: FoundDetails; totalPages: number | null }> {
  const { getDocument, VerbosityLevel } = await loadPdfjs()
  // PDF.js takes the buffer it is given, so it gets a copy.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: VerbosityLevel.ERRORS })

  try {
    const pdf = await task.promise
    const { info, metadata } = await pdf.getMetadata()
    const { Title, Author, Subject } = InfoSchema.parse(info)
    const fromInfo = infoDetails({ Title, Author, Subject })
    const fromXmp = metadata ? xmpOrNothing(String(metadata.getRaw())) : fromInfo

    const details = {
      ...fromXmp,
      title: fromXmp.title ?? fromInfo.title,
      author: fromXmp.author ?? fromInfo.author,
      description: fromXmp.description ?? fromInfo.description,
    }

    return { details, totalPages: pdf.numPages || null }
  } finally {
    await task.destroy()
  }
}

function xmpOrNothing(packet: string): FoundDetails {
  try {
    return readXmp(packet)
  } catch {
    return foundDetails({})
  }
}

// Writing

const infoEntries = [
  ['Title', 'title'],
  ['Author', 'author'],
  ['Subject', 'description'],
] as const satisfies [string, DetailName][]

// The original bytes stay in front, unchanged: the reader streams byte ranges of this file while it
// is open, and a digital signature covers them.
export async function writePdf(
  bytes: Uint8Array,
  details: BookDetails,
  now: Date,
): Promise<Uint8Array | null> {
  const section = lastSection(bytes)

  if (section.trailer.has(name('Encrypt'))) return null

  const document = await PDFDocument.load(bytes, { updateMetadata: false })
  const { context } = document
  const root = section.trailer.get(name('Root'))

  if (!(root instanceof PDFRef)) throw new Error('The PDF has no catalog reference.')

  const catalog = context.lookup(root, PDFDict)

  // A certified PDF allows at most form entries, signatures and comments after its signature.
  if (catalog.lookupMaybe(name('Perms'), PDFDict)?.has(name('DocMDP'))) return null

  const infoRef = section.trailer.get(name('Info'))
  const info = context.lookupMaybe(infoRef, PDFDict) ?? PDFDict.withContext(context)
  const metadataRef = catalog.get(name('Metadata'))
  const metadata = context.lookup(metadataRef)

  const packet =
    metadata instanceof PDFRawStream
      ? new TextDecoder('utf-8', { fatal: true }).decode(decodePDFRawStream(metadata).decode())
      : ''

  // Find what has to change
  const fromInfo = infoDetails(
    Object.fromEntries(
      infoEntries.map(([key]) => {
        const value = info.lookup(name(key))

        return [
          key,
          value instanceof PDFString || value instanceof PDFHexString
            ? value.decodeText()
            : undefined,
        ]
      }),
    ),
  )

  const staleInfo = infoEntries.filter(([, detail]) => fromInfo[detail] !== details[detail])

  if (!staleInfo.length && packet && sameDetails(readXmp(packet), details)) return bytes

  // Build the new objects
  let size = Math.max(
    section.trailer.lookup(name('Size'), PDFNumber).asNumber(),
    context.largestObjectNumber + 1,
  )

  const objects = new Map<PDFRef, PDFObject>()

  const put = (existing: PDFObject | undefined, object: PDFObject): PDFRef => {
    const ref = existing instanceof PDFRef ? existing : PDFRef.of(size++)

    objects.set(ref, object)

    return ref
  }

  const newInfo = info.clone(context)

  for (const [key, detail] of staleInfo) {
    const value =
      detail === 'description' ? pdfDescription.write(details.description) : details[detail]

    if (value) newInfo.set(name(key), PDFHexString.fromText(value))
    else newInfo.delete(name(key))
  }

  newInfo.set(name('ModDate'), PDFString.fromDate(now))

  const newInfoRef = put(infoRef, newInfo)

  const newMetadataRef = put(
    metadataRef,
    context.stream(Buffer.from(writeXmp(packet, details, now)), {
      Type: 'Metadata',
      Subtype: 'XML',
    }),
  )

  if (newMetadataRef !== metadataRef) {
    const newCatalog = catalog.clone(context)

    newCatalog.set(name('Metadata'), newMetadataRef)
    put(root, newCatalog)
  }

  const written = append(bytes, section, objects, newInfoRef, size)

  const check = await readPdf(written)

  if (check.totalPages !== document.getPageCount() || check.details.title !== details.title)
    throw new Error('The PDF does not read back as written.')

  return written
}

const name = (key: string): PDFName => PDFName.of(key)

interface Section {
  offset: number
  trailer: PDFDict
  // A file with cross-reference streams must get another one, not a table.
  isStream: boolean
}

function lastSection(bytes: Uint8Array): Section {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = file.lastIndexOf('startxref')

  const offset = end < 0 ? NaN : Number(/\d+/.exec(file.toString('latin1', end, end + 64))?.[0])

  const head = file.toString('latin1', offset, offset + 64)
  const stream = /^\s*\d+\s+\d+\s+obj/.exec(head)

  const parse = (from: number): PDFObject =>
    PDFObjectParser.forBytes(bytes.subarray(from), PDFContext.create()).parseObject()

  if (stream) {
    const object = parse(offset + stream[0].length)

    if (object instanceof PDFRawStream && object.dict.get(name('Type')) === name('XRef'))
      return { offset, trailer: object.dict, isStream: true }
  } else if (/^\s*xref\s/.test(head)) {
    const trailer = parse(file.indexOf('trailer', offset) + 'trailer'.length)

    if (trailer instanceof PDFDict) return { offset, trailer, isStream: false }
  }

  throw new Error('The PDF has no cross-reference section where it says.')
}

function append(
  bytes: Uint8Array,
  section: Section,
  objects: Map<PDFRef, PDFObject>,
  info: PDFRef,
  size: number,
): Uint8Array {
  const parts: Uint8Array[] = [bytes]
  const entries: { ref: PDFRef; offset: number }[] = []
  let offset = bytes.byteLength

  const write = (part: string | PDFObject): void => {
    let content: Uint8Array

    if (typeof part === 'string') content = Buffer.from(part, 'latin1')
    else {
      content = new Uint8Array(part.sizeInBytes())
      part.copyBytesInto(content, 0)
    }

    parts.push(content)
    offset += content.byteLength
  }

  const writeObject = (ref: PDFRef, object: PDFObject): void => {
    write(`${ref.objectNumber} ${ref.generationNumber} obj\n`)
    write(object)
    write('\nendobj\n')
  }

  write('\n')

  for (const [ref, object] of objects) {
    entries.push({ ref, offset })
    writeObject(ref, object)
  }

  const start = offset
  const trailer = section.trailer.clone()

  // These describe the old section, not the document.
  for (const key of ['Type', 'W', 'Index', 'Filter', 'DecodeParms', 'Length', 'XRefStm'])
    trailer.delete(name(key))

  trailer.set(name('Info'), info)
  trailer.set(name('Prev'), PDFNumber.of(section.offset))

  if (section.isStream) entries.push({ ref: PDFRef.of(size++), offset: start })

  trailer.set(name('Size'), PDFNumber.of(size))
  const own = entries.at(-1)

  entries.sort((a, b) => a.ref.objectNumber - b.ref.objectNumber)

  if (section.isStream && own) {
    // Each row is a type (1, an object at an offset), the offset and the generation.
    const table = Buffer.alloc(entries.length * 7)

    entries.forEach(({ ref, offset }, row) => {
      table.writeUInt8(1, row * 7)
      table.writeUInt32BE(offset, row * 7 + 1)
      table.writeUInt16BE(ref.generationNumber, row * 7 + 5)
    })

    trailer.set(name('Type'), name('XRef'))
    trailer.set(name('W'), trailer.context.obj([1, 4, 2]))

    trailer.set(
      name('Index'),
      trailer.context.obj(entries.flatMap(({ ref }) => [ref.objectNumber, 1])),
    )

    writeObject(own.ref, PDFRawStream.of(trailer, table))
  } else {
    write('xref\n')

    for (const { ref, offset } of entries)
      write(
        `${ref.objectNumber} 1\n${String(offset).padStart(10, '0')} ${String(ref.generationNumber).padStart(5, '0')} n \n`,
      )

    write('trailer\n')
    write(trailer)
  }

  write(`\nstartxref\n${start}\n%%EOF\n`)

  return Buffer.concat(parts)
}

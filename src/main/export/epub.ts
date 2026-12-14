import type { Document, Element } from '@xmldom/xmldom'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { parse, toElement, type ParsedCFI } from 'foliate-js/epubcfi.js'
import { posix } from 'node:path'
import type { ExportMark } from '@shared/exportMarks'
import { ContainerSchema, PackageSchema, metadataText, xml } from '@main/epubPackage'
import { changedDetails, type Details, type ExportInput, type ExportOutput } from './details'
import { annotateChapter, noteId, refId } from './epubChapter'
import { OPS, XHTML, childElements, escapeXml, parseXml, serializeXml, xmlText } from './xml'

const DC = 'http://purl.org/dc/elements/1.1/'
const CONTAINER = 'META-INF/container.xml'

// Archive

type Archive = Map<string, { data: Uint8Array; stored: boolean }>

// fflate reads a name without the UTF-8 flag as Latin-1, but many tools write UTF-8 without it.
function entryName(name: string): string {
  const bytes = Buffer.from(name, 'latin1')

  if (bytes.toString('latin1') !== name) return name

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return name
  }
}

function readArchive(bytes: Uint8Array, wanted?: (name: string) => boolean): Archive {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const names = new Map<string, string>()
  const stored = new Set<string>()

  // fflate hides the flag that marks a name as UTF-8. It filters in the order of the central
  // directory, so this reads the same record. A ZIP64 file keeps the offset elsewhere.
  let record = zip.readUInt32LE(zip.lastIndexOf('PK\x05\x06') + 16)

  const files = unzipSync(bytes, {
    filter: (file) => {
      const known = record + 46 <= zip.length
      const utf8 = known && (zip.readUInt16LE(record + 8) & 0x800) !== 0

      if (known)
        record += [28, 30, 32].reduce((size, at) => size + zip.readUInt16LE(record + at), 46)

      names.set(file.name, utf8 ? file.name : entryName(file.name))
      if (!file.compression) stored.add(file.name)

      return wanted?.(file.name) ?? true
    },
  })

  return new Map(
    Object.entries(files).map(([name, data]) => [
      names.get(name) ?? name,
      {
        data,
        stored: stored.has(name) || /\.(jpe?g|png|gif|webp|mp[34]|m4[av]|woff2?)$/i.test(name),
      },
    ]),
  )
}

// Reading systems recognise an EPUB by its first entry, an uncompressed `mimetype`.
function writeArchive(archive: Archive): Uint8Array {
  const files: Zippable = { mimetype: [strToU8('application/epub+zip'), { level: 0 }] }

  for (const [name, { data, stored }] of archive)
    if (name !== 'mimetype') files[name] = [data, { level: stored ? 0 : 6 }]

  return zipSync(files)
}

const readText = (archive: Archive, name: string): string => {
  const entry = archive.get(name)

  if (!entry) throw new Error(`The EPUB has no ${name}.`)

  return strFromU8(entry.data)
}

const writeText = (archive: Archive, name: string, text: string): void => {
  archive.set(name, { data: strToU8(text), stored: false })
}

// A link from one file of the book to another.
const relativeUrl = (from: string, to: string): string =>
  encodeURI(posix.relative(posix.dirname(from), to)).replace(/[?#]/g, encodeURIComponent)

// Package

interface Package {
  path: string
  doc: Document
  root: Element
  manifest: Element
  spine: Element
  epub3: boolean
}

function readPackage(archive: Archive): Package {
  const container = parseXml(readText(archive, CONTAINER), 'application/xml')

  const path = Array.from(container.getElementsByTagNameNS('*', 'rootfile'))
    .find((file) => file.getAttribute('media-type') === 'application/oebps-package+xml')
    ?.getAttribute('full-path')

  const doc = parseXml(readText(archive, path ?? ''), 'application/xml')
  const root = doc.documentElement
  const [manifest] = root ? childElements(root, 'manifest') : []
  const [spine] = root ? childElements(root, 'spine') : []

  if (!path || !root || !manifest || !spine) throw new Error('The EPUB has no reading order.')

  return {
    path,
    doc,
    root,
    manifest,
    spine,
    epub3: root.getAttribute('version')?.startsWith('3') ?? false,
  }
}

// What an import reads, so a book nobody edited compares equal.
function heldDetails(bytes: Uint8Array): { title: string | null; author: string | null } {
  try {
    const archive = readArchive(bytes, (name) => name === CONTAINER || name.endsWith('.opf'))

    const path = ContainerSchema.parse(xml.parse(readText(archive, CONTAINER))).container.rootfiles
      .rootfile['@_full-path']

    const { metadata } = PackageSchema.parse(xml.parse(readText(archive, path))).package

    return { title: metadataText(metadata.title), author: metadataText(metadata.creator) }
  } catch {
    return { title: null, author: null }
  }
}

// An import joins several titles or creators into one text, so a new text replaces all of them.
function writeDetail(
  { doc, root }: Package,
  name: 'title' | 'creator',
  value: string | null,
): void {
  const [metadata] = childElements(root, 'metadata')

  if (!metadata) throw new Error('The EPUB has no metadata.')

  const refinements = (element: Element): Element[] => {
    const id = element.getAttribute('id')

    return id
      ? childElements(metadata, 'meta').filter((meta) => meta.getAttribute('refines') === `#${id}`)
      : []
  }

  const [first, ...rest] = childElements(metadata, name)

  for (const element of value === null && first ? [first, ...rest] : rest)
    for (const stale of [element, ...refinements(element)]) metadata.removeChild(stale)

  if (value === null) return

  const element = first ?? metadata.appendChild(doc.createElementNS(DC, `dc:${name}`))

  element.textContent = xmlText(value)

  // The text other apps sort by belongs to the old value.
  for (const attribute of Array.from(element.attributes))
    if (attribute.localName === 'file-as') element.removeAttributeNode(attribute)

  for (const meta of refinements(element))
    if (meta.getAttribute('property') === 'file-as') metadata.removeChild(meta)
}

// Splits a CFI into its chapter and the position in it, like `resolveCFI` in foliate's epub.js.
function chapterOf(
  { doc, path, manifest, spine }: Package,
  locator: string,
): { path: string; index: number; cfi: ParsedCFI } | null {
  const cfi = parse(locator)
  const steps = ('parent' in cfi ? cfi.parent : cfi).shift()

  if (!steps?.length || !doc.documentElement) return null

  // Foliate drops the id on the last step too, because some apps write a wrong one.
  steps[steps.length - 1].id = null

  const itemref = toElement({ documentElement: doc.documentElement }, steps)
  const idref = itemref?.getAttribute('idref')

  const href = childElements(manifest, 'item')
    .find((item) => item.getAttribute('id') === idref)
    ?.getAttribute('href')

  if (!itemref || !href) return null

  return {
    path: posix.join(posix.dirname(path), decodeURIComponent(href)),
    index: childElements(spine, 'itemref').indexOf(itemref),
    cfi,
  }
}

// Notes chapter

interface Note {
  mark: ExportMark
  // The chapter that links to this note, or null for a mark that could not be placed.
  chapter: string | null
}

function notesChapter(notes: Note[], path: string, epub3: boolean): string {
  const entries = notes.map(({ mark, chapter }, index) => {
    const { mark: shape } = mark.annotation
    const number = `[${index + 1}]`

    const label = chapter
      ? `<a href="${escapeXml(`${relativeUrl(path, chapter)}#${refId(mark)}`)}">${number}</a>`
      : number

    const passage =
      shape.type === 'highlight'
        ? `“${escapeXml(shape.quote.replace(/\s+/g, ' '))}”`
        : '<em>Sticky note</em>'

    const comment = mark.comment ? `<p>${escapeXml(mark.comment).replace(/\n/g, '<br/>')}</p>` : ''
    const type = epub3 ? ' epub:type="footnote"' : ''

    return `<div id="${noteId(mark)}"${type}><p>${label} ${passage}</p>${comment}</div>`
  })

  const ops = epub3 ? ` xmlns:epub="${OPS}"` : ''

  const doctype = epub3
    ? '<!DOCTYPE html>'
    : '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">'

  return `<?xml version="1.0" encoding="utf-8"?>
${doctype}
<html xmlns="${XHTML}"${ops}>
<head><title>Notes</title></head>
<body>
<h1>Notes</h1>
${entries.join('\n')}
</body>
</html>
`
}

// `name`, or `name-2` and so on when the book, perhaps an earlier export, already has it.
function freeName(taken: (name: string) => boolean, name: string): string {
  let free = name

  for (let copy = 2; taken(free); copy++) free = `${name}-${copy}`

  return free
}

function addToPackage({ doc, path, manifest, spine }: Package, notesPath: string): void {
  const ids = new Set(
    Array.from(doc.getElementsByTagName('*')).map((item) => item.getAttribute('id')),
  )

  const id = freeName((name) => ids.has(name), 'dogear-notes')
  const prefix = manifest.prefix ? `${manifest.prefix}:` : ''
  const item = doc.createElementNS(manifest.namespaceURI, `${prefix}item`)
  const itemref = doc.createElementNS(spine.namespaceURI, `${prefix}itemref`)

  item.setAttribute('id', id)
  item.setAttribute('href', relativeUrl(path, notesPath))
  item.setAttribute('media-type', 'application/xhtml+xml')
  itemref.setAttribute('idref', id)
  manifest.appendChild(item)
  spine.appendChild(itemref)
}

// Document

function writeMarks(archive: Archive, pack: Package, marks: ExportMark[]): number {
  const folder = posix.dirname(pack.path)

  const notesPath = `${freeName(
    (name) => archive.has(`${name}.xhtml`),
    posix.join(folder, 'dogear-notes'),
  )}.xhtml`

  // Group the marks by chapter, in reading order
  const chapters = new Map<
    string,
    { index: number; marks: { mark: ExportMark; cfi: ParsedCFI }[] }
  >()

  const lost: ExportMark[] = []

  for (const mark of marks) {
    const { locator } = mark.annotation

    if (locator.kind !== 'epub') continue

    let found: ReturnType<typeof chapterOf> = null

    try {
      found = chapterOf(pack, locator.cfi)
    } catch {
      // Not a CFI of this book.
    }

    if (!found) {
      lost.push(mark)
      continue
    }

    const chapter = chapters.get(found.path) ?? { index: found.index, marks: [] }

    chapter.marks.push({ mark, cfi: found.cfi })
    chapters.set(found.path, chapter)
  }

  // Write each chapter, numbering its notes after those before it
  const notes: Note[] = []
  let unplaced = 0

  const listUnplaced = (marks: ExportMark[]): void => {
    unplaced += marks.length
    notes.push(...marks.map((mark) => ({ mark, chapter: null })))
  }

  for (const [path, { marks }] of [...chapters].sort(([, a], [, b]) => a.index - b.index))
    try {
      const chapter = annotateChapter(readText(archive, path), marks, {
        notesHref: relativeUrl(path, notesPath),
        epub3: pack.epub3,
        firstNumber: notes.length + 1,
      })

      if (chapter.unplaced.length < marks.length) writeText(archive, path, chapter.source)

      notes.push(...chapter.noted.map((mark) => ({ mark, chapter: path })))
      listUnplaced(chapter.unplaced)
    } catch {
      listUnplaced(marks.map(({ mark }) => mark))
    }

  listUnplaced(lost)

  if (notes.length) {
    writeText(archive, notesPath, notesChapter(notes, notesPath, pack.epub3))
    addToPackage(pack, notesPath)
  }

  return unplaced
}

export function exportEpub(input: ExportInput): ExportOutput {
  const changed: Partial<Details> = changedDetails(
    input.details,
    heldDetails(input.bytes),
    input.fallbackTitle,
  )

  if (!input.marks.length && !Object.keys(changed).length) return { bytes: null, unplaced: 0 }

  let archive: Archive
  let pack: Package

  try {
    archive = readArchive(input.bytes)
    pack = readPackage(archive)
  } catch (cause) {
    throw new Error('This EPUB is damaged, so Dogear cannot write your changes into it.', { cause })
  }

  const before = serializeXml(pack.doc)
  const unplaced = writeMarks(archive, pack, input.marks)

  if (changed.title !== undefined) writeDetail(pack, 'title', changed.title)
  if (changed.author !== undefined) writeDetail(pack, 'creator', changed.author)

  const after = serializeXml(pack.doc)

  if (after !== before) writeText(archive, pack.path, after)

  return { bytes: writeArchive(archive), unplaced }
}

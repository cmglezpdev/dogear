import type { Document, Element } from '@xmldom/xmldom'
import { strFromU8, strToU8 } from 'fflate'
import { parse, toElement, type ParsedCFI } from 'foliate-js/epubcfi.js'
import { posix } from 'node:path'
import type { ExportMark } from '@shared/exportMarks'
import { escapeXml } from '@main/details/xml'
import { containerPath, readArchive, writeArchive, type Archive } from '@main/epubArchive'
import { annotateChapter, noteId, refId } from './epubChapter'
import type { ExportInput, ExportOutput } from './types'
import { OPS, XHTML, childElements, parseXml, serializeXml } from './xml'

// Archive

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
  const container = parseXml(readText(archive, containerPath), 'application/xml')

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

export function exportEpub({ bytes, marks }: ExportInput): ExportOutput {
  if (!marks.length) return { bytes: null, unplaced: 0 }

  let archive: Archive
  let pack: Package

  try {
    archive = readArchive(bytes)
    pack = readPackage(archive)
  } catch (cause) {
    throw new Error('This EPUB is damaged, so Dogear cannot write your changes into it.', { cause })
  }

  const before = serializeXml(pack.doc)
  const unplaced = writeMarks(archive, pack, marks)
  const after = serializeXml(pack.doc)

  if (after !== before) writeText(archive, pack.path, after)

  return { bytes: writeArchive(archive), unplaced }
}

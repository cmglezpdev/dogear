import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFPage,
} from 'pdf-lib'
import { colorValues, defaultNotePoint } from '@shared/annotationLook'
import type { Annotation, AnnotationColor, PdfAnnotation, Point } from '@shared/contracts'
import type { ExportMark } from '@shared/exportMarks'
import { changedDetails, type ExportInput, type ExportOutput } from './details'

const PRINT = 4

// pdf.js draws the icon of a note this big from its top left corner, whatever its rect says.
const NOTE_SIZE = 22

// Page geometry

// The visible part of a page in PDF points: x0, y0 (bottom left) and x1, y1 (top right).
export type Box = [number, number, number, number]

export interface PageView {
  box: Box
  rotation: number
}

// Marks are stored as fractions of the page as pdf.js shows it, from its top left corner.
export function pagePoint({ box: [x0, y0, x1, y1], rotation }: PageView, { x, y }: Point): Point {
  const width = x1 - x0
  const height = y1 - y0

  if (rotation === 90) return { x: x0 + y * width, y: y0 + x * height }
  if (rotation === 180) return { x: x1 - x * width, y: y0 + y * height }
  if (rotation === 270) return { x: x1 - y * width, y: y1 - x * height }

  return { x: x0 + x * width, y: y1 - y * height }
}

function pageBox(page: PDFPage, name: string): Box | null {
  const value = page.doc.context.lookup(page.node.getInheritableAttribute(PDFName.of(name)))

  if (!(value instanceof PDFArray) || value.size() !== 4) return null

  const [a, b, c, d] = value.asArray().map((item) => {
    const number = page.doc.context.lookup(item)

    return number instanceof PDFNumber ? number.asNumber() : NaN
  })

  const box: Box = [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]

  return box[2] > box[0] && box[3] > box[1] ? box : null
}

// The same view pdf.js computes, including what it falls back to.
function pageView(page: PDFPage): PageView {
  const media = pageBox(page, 'MediaBox') ?? [0, 0, 612, 792]
  const crop = pageBox(page, 'CropBox') ?? media

  const shared: Box = [
    Math.max(media[0], crop[0]),
    Math.max(media[1], crop[1]),
    Math.min(media[2], crop[2]),
    Math.min(media[3], crop[3]),
  ]

  const angle = page.getRotation().angle

  return {
    box: shared[2] > shared[0] && shared[3] > shared[1] ? shared : media,
    rotation: angle % 90 ? 0 : ((angle % 360) + 360) % 360,
  }
}

function bounds(points: Point[], margin = 0): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]

  for (const { x, y } of points) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }

  return [x0 - margin, y0 - margin, x1 + margin, y1 + margin]
}

// Annotations

const round = (value: number): number => Math.round(value * 1000) / 1000

const flat = (points: Point[]): number[] => points.flatMap(({ x, y }) => [round(x), round(y)])

const pdfColor = (color: AnnotationColor): number[] =>
  [1, 3, 5].map((at) => round(parseInt(colorValues[color].slice(at, at + 2), 16) / 255))

// Some viewers draw nothing for a highlight or ink without its own appearance.
function appearance(page: PDFPage, rect: number[], content: string, resources = {}): object {
  const stream = page.doc.context.flateStream(content, {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: rect,
    Resources: resources,
  })

  return { AP: { N: page.doc.context.register(stream) } }
}

function highlight(
  page: PDFPage,
  view: PageView,
  rects: { x: number; y: number; width: number; height: number }[],
  color: AnnotationColor,
): object {
  const quads = rects.map(({ x, y, width, height }) =>
    [
      { x, y },
      { x: x + width, y },
      { x, y: y + height },
      { x: x + width, y: y + height },
    ].map((corner) => pagePoint(view, corner)),
  )

  const rect = bounds(quads.flat()).map(round)

  // One path, so overlapping rects do not darken each other.
  const path = quads.map((quad) => {
    const [x0, y0, x1, y1] = bounds(quad)

    return `${[x0, y0, x1 - x0, y1 - y0].map(round).join(' ')} re`
  })

  return {
    Subtype: 'Highlight',
    Rect: rect,
    QuadPoints: quads.flatMap(flat),
    ...appearance(page, rect, `/Multiply gs ${pdfColor(color).join(' ')} rg ${path.join(' ')} f`, {
      ExtGState: { Multiply: { Type: 'ExtGState', BM: 'Multiply' } },
    }),
  }
}

function ink(
  page: PDFPage,
  view: PageView,
  strokes: { points: Point[]; width: number }[],
  color: AnnotationColor,
): object {
  const [x0, y0, x1, y1] = view.box
  const shownWidth = view.rotation % 180 ? y1 - y0 : x1 - x0

  const lines = strokes.map((stroke) => ({
    points: stroke.points.map((point) => pagePoint(view, point)),
    width: round(stroke.width * shownWidth),
  }))

  const width = Math.max(...lines.map((line) => line.width))

  const rect = bounds(
    lines.flatMap((line) => line.points),
    width / 2,
  ).map(round)

  const paths = lines.map((line) => {
    const [first, ...rest] = line.points.map((point) => flat([point]).join(' '))

    return `${line.width} w ${first} m ${rest.map((point) => `${point} l`).join(' ')} S`
  })

  return {
    Subtype: 'Ink',
    Rect: rect,
    InkList: lines.map((line) => flat(line.points)),
    BS: { W: width, S: 'S' },
    ...appearance(page, rect, `1 J 1 j ${pdfColor(color).join(' ')} RG ${paths.join(' ')}`),
  }
}

// The icon sits on its point and stays inside the page.
function stickyNote(view: PageView, at: Point): object {
  const [x0, y0, x1, y1] = view.box
  const point = pagePoint(view, at)
  const left = Math.max(x0, Math.min(x1 - NOTE_SIZE, point.x - NOTE_SIZE / 2))
  const bottom = Math.max(y0, Math.min(y1 - NOTE_SIZE, point.y - NOTE_SIZE / 2))

  return {
    Subtype: 'Text',
    Name: 'Note',
    Rect: [left, bottom, left + NOTE_SIZE, bottom + NOTE_SIZE].map(round),
  }
}

function markShape(
  page: PDFPage,
  view: PageView,
  { mark, color }: PdfAnnotation,
  drawn: boolean,
): object {
  if (mark.type === 'note') return stickyNote(view, mark.point ?? defaultNotePoint)

  if (mark.type === 'highlight')
    return drawn ? highlight(page, view, mark.rects, color) : stickyNote(view, mark.rects[0])

  return drawn ? ink(page, view, mark.strokes, color) : stickyNote(view, mark.strokes[0].points[0])
}

const isPdf = (annotation: Annotation): annotation is PdfAnnotation =>
  annotation.locator.kind === 'pdf'

function addMark(doc: PDFDocument, { annotation, drawn, comment }: ExportMark): void {
  if (!isPdf(annotation)) return

  const page = doc.getPage(annotation.locator.page - 1)

  const ref = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      ...markShape(page, pageView(page), annotation, drawn),
      P: page.ref,
      F: PRINT,
      C: pdfColor(annotation.color),
      NM: PDFString.of(annotation.id),
      CreationDate: PDFString.fromDate(new Date(annotation.created_at)),
      M: PDFString.fromDate(new Date(annotation.updated_at)),
      ...(comment === null ? {} : { Contents: PDFHexString.fromText(comment) }),
    }),
  )

  const annots = page.node.Annots()

  if (annots) annots.push(ref)
  else page.node.set(PDFName.of('Annots'), doc.context.obj([ref]))
}

// Document

async function open(bytes: Uint8Array): Promise<PDFDocument | null> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false })
  } catch {
    return null
  }
}

function writeDetails(doc: PDFDocument, title?: string, author?: string | null): void {
  if (title !== undefined) doc.setTitle(title)
  if (author) doc.setAuthor(author)

  if (author === null)
    doc.context.lookupMaybe(doc.context.trailerInfo.Info, PDFDict)?.delete(PDFName.of('Author'))

  // The XMP packet repeats the old details, and other apps prefer it.
  const metadata = PDFName.of('Metadata')
  const packet = doc.catalog.get(metadata)

  doc.catalog.delete(metadata)
  if (packet instanceof PDFRef) doc.context.delete(packet)
}

export async function exportPdf(input: ExportInput): Promise<ExportOutput> {
  const doc = await open(input.bytes)

  // An import reads the two together, so one that fails leaves both empty.
  let held: { title: string | null; author: string | null } = { title: null, author: null }

  try {
    if (doc)
      held = {
        title: doc.getTitle()?.trim() || null,
        author: doc.getAuthor()?.trim() || null,
      }
  } catch {
    // The file's own details are unreadable.
  }

  const { title, author } = changedDetails(input.details, held, input.fallbackTitle)
  const detailsChanged = title !== undefined || author !== undefined

  if (!input.marks.length && !detailsChanged) return { bytes: null, unplaced: 0 }

  try {
    if (!doc) throw new Error('The PDF cannot be parsed.')

    for (const mark of input.marks) addMark(doc, mark)
    if (detailsChanged) writeDetails(doc, title, author)

    return { bytes: await doc.save({ updateFieldAppearances: false }), unplaced: 0 }
  } catch (cause) {
    const problem = Buffer.from(input.bytes).includes('/Encrypt') ? 'locked' : 'damaged'

    throw new Error(`This PDF is ${problem}, so Dogear cannot write your changes into it.`, {
      cause,
    })
  }
}

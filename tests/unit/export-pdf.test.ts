import { expect, test } from 'vitest'
import { PDFDocument, PDFName, degrees } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { exportPdf } from '@main/export/pdf'
import type { Details } from '@main/export/details'
import type { ExportMark } from '@shared/exportMarks'
import { pdfHighlight, pdfInk, pdfNote } from './exportFixtures'

const held: Details = { title: 'A walk', author: 'Dogear' }

async function book(change?: (doc: PDFDocument) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create()

  doc.addPage([480, 640])
  doc.setTitle(held.title)
  doc.setAuthor(held.author!)
  change?.(doc)

  return doc.save()
}

async function write(
  bytes: Uint8Array,
  marks: ExportMark[],
  details: Details | null = held,
): Promise<Uint8Array> {
  const output = await exportPdf({ bytes, marks, details, fallbackTitle: 'a-walk' })

  if (!output.bytes) throw new Error('Nothing was written.')

  return output.bytes
}

// What the reader itself would show, read with the PDF engine it uses.
async function read(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  const page = await doc.getPage(1)
  const viewport = page.getViewport({ scale: 1 })

  const fraction = (x: number, y: number) => {
    const [left, top] = viewport.convertToViewportPoint(x, y)

    return { x: left / viewport.width, y: top / viewport.height }
  }

  return { doc, viewport, fraction, annotations: await page.getAnnotations() }
}

const rects = [
  { x: 0.1, y: 0.2, width: 0.5, height: 0.03 },
  { x: 0.1, y: 0.24, width: 0.3, height: 0.03 },
]

const line = {
  points: [
    { x: 0.2, y: 0.5 },
    { x: 0.4, y: 0.55 },
    { x: 0.6, y: 0.5 },
  ],
  width: 0.01,
}

const pages: [string, number, boolean][] = [
  ['upright', 0, false],
  ['turned 90', 90, false],
  ['turned 180', 180, false],
  ['turned 270', 270, false],
  ['turned -90', -90, false],
  ['cropped', 0, true],
  ['cropped and turned 90', 90, true],
  ['cropped and turned 270', 270, true],
]

test.each(pages)('marks keep their place on a page that is %s', async (_, angle, cropped) => {
  const source = await book((doc) => {
    const page = doc.getPage(0)

    page.setRotation(degrees(angle))

    if (cropped) {
      page.setMediaBox(-20, 30, 480, 640)
      // Sticks out of the media box, so the visible page is where the two overlap.
      page.setCropBox(40, 90, 900, 400)
    }
  })

  const output = await write(source, [
    { annotation: pdfHighlight(rects), drawn: true, comment: null },
    { annotation: pdfInk([line]), drawn: true, comment: null },
    { annotation: pdfNote({ x: 0.7, y: 0.3 }, ''), drawn: false, comment: '' },
  ])

  const { annotations, fraction, viewport } = await read(output)
  const [highlight, ink, note] = annotations

  // Top left, top right, bottom left, bottom right of each line, as the reader sees them
  const corners = rects.flatMap(({ x, y, width, height }) => [
    { x, y },
    { x: x + width, y },
    { x, y: y + height },
    { x: x + width, y: y + height },
  ])

  const raw = await PDFDocument.load(output)

  const quads = raw.context
    .lookup(raw.getPage(0).node.Annots()!.get(0))!
    .toString()
    .match(/QuadPoints \[([^\]]*)/)![1]
    .trim()
    .split(/\s+/)
    .map(Number)

  expect(highlight).toMatchObject({ subtype: 'Highlight', hasAppearance: true })

  corners.forEach((corner, index) => {
    const at = fraction(quads[index * 2], quads[index * 2 + 1])

    expect(at.x).toBeCloseTo(corner.x, 4)
    expect(at.y).toBeCloseTo(corner.y, 4)
  })

  expect(ink).toMatchObject({ subtype: 'Ink', hasAppearance: true })
  expect(ink.borderStyle.width).toBeCloseTo(line.width * viewport.width, 2)

  line.points.forEach((point, index) => {
    const at = fraction(ink.inkLists[0][index * 2], ink.inkLists[0][index * 2 + 1])

    expect(at.x).toBeCloseTo(point.x, 4)
    expect(at.y).toBeCloseTo(point.y, 4)
  })

  const [x0, y0, x1, y1] = note.rect
  const centre = fraction((x0 + x1) / 2, (y0 + y1) / 2)

  expect(note.subtype).toBe('Text')
  expect(centre.x).toBeCloseTo(0.7, 4)
  expect(centre.y).toBeCloseTo(0.3, 4)
})

test('a mark carries its comment, colour, id and dates', async () => {
  const annotation = pdfHighlight(rects, { color: 'blue' })
  const comment = 'Línea uno — 日本語 🎈\nsecond line'

  const { annotations } = await read(
    await write(await book(), [{ annotation, drawn: true, comment }]),
  )

  expect(annotations[0].contentsObj.str).toBe(comment)
  expect([...annotations[0].color]).toEqual([120, 169, 229])
  expect(annotations[0].modificationDate).toBe('D:20260311104500Z')
  expect(annotations[0].creationDate).toBe('D:20260310093000Z')
})

test('the comment of a highlight or drawing that is left out becomes a note at its place', async () => {
  const { annotations, fraction } = await read(
    await write(await book(), [
      { annotation: pdfHighlight(rects), drawn: false, comment: 'On the words' },
      { annotation: pdfInk([line]), drawn: false, comment: 'On the line' },
    ]),
  )

  expect(annotations.map(({ subtype, contentsObj }) => [subtype, contentsObj.str])).toEqual([
    ['Text', 'On the words'],
    ['Text', 'On the line'],
  ])

  for (const [index, point] of [rects[0], line.points[0]].entries()) {
    const [x0, y0, x1, y1] = annotations[index].rect
    const centre = fraction((x0 + x1) / 2, (y0 + y1) / 2)

    expect(centre.x).toBeCloseTo(point.x, 4)
    expect(centre.y).toBeCloseTo(point.y, 4)
  }
})

test('the annotations the file already had stay, before the new ones', async () => {
  const source = await book((doc) => {
    const link = doc.context.register(
      doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50] }),
    )

    doc.getPage(0).node.set(PDFName.of('Annots'), doc.context.obj([link]))
  })

  const { annotations } = await read(
    await write(source, [{ annotation: pdfHighlight(rects), drawn: true, comment: null }]),
  )

  expect(annotations.map(({ subtype }) => subtype)).toEqual(['Link', 'Highlight'])
})

const withXmp = (doc: PDFDocument): void => {
  const packet = doc.context.stream('<x:xmpmeta>A walk</x:xmpmeta>', {
    Type: 'Metadata',
    Subtype: 'XML',
  })

  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(packet))
}

test('changed details replace the old ones, and the XMP copy of the old ones goes', async () => {
  const output = await write(await book(withXmp), [], { title: 'Paseo 🌳', author: null })
  const doc = await PDFDocument.load(output, { updateMetadata: false })

  expect(doc.getTitle()).toBe('Paseo 🌳')
  expect(doc.getAuthor()).toBeUndefined()
  expect(doc.catalog.get(PDFName.of('Metadata'))).toBeUndefined()
  expect(Buffer.from(output).includes('xmpmeta')).toBe(false)
})

test('equal details are left alone, with the XMP data', async () => {
  const source = await book(withXmp)

  const output = await write(source, [
    { annotation: pdfHighlight(rects), drawn: true, comment: null },
  ])

  expect(Buffer.from(output).includes('xmpmeta')).toBe(true)

  await expect(
    exportPdf({ bytes: source, marks: [], details: held, fallbackTitle: 'a-walk' }),
  ).resolves.toEqual({ bytes: null, unplaced: 0 })
})

test('a PDF without a title does not get the file name an import shows for it', async () => {
  const doc = await PDFDocument.create({ updateMetadata: false })

  doc.addPage()

  await expect(
    exportPdf({
      bytes: await doc.save(),
      marks: [],
      details: { title: 'a-walk', author: null },
      fallbackTitle: 'a-walk',
    }),
  ).resolves.toEqual({ bytes: null, unplaced: 0 })
})

test('a locked PDF says so when there is something to write into it', async () => {
  const doc = await PDFDocument.load(await book())

  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard' }))

  const bytes = await doc.save({ useObjectStreams: false })
  const details = { title: 'a-walk', author: null }
  const mark = { annotation: pdfHighlight(rects), drawn: true, comment: null }

  await expect(
    exportPdf({ bytes, marks: [mark], details, fallbackTitle: 'a-walk' }),
  ).rejects.toThrow('This PDF is locked, so Dogear cannot write your changes into it.')

  await expect(exportPdf({ bytes, marks: [], details, fallbackTitle: 'a-walk' })).resolves.toEqual({
    bytes: null,
    unplaced: 0,
  })
})

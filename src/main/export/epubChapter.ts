import type { Document, Element, Node } from '@xmldom/xmldom'
import { toRange, type ParsedCFI } from 'foliate-js/epubcfi.js'
import { colorValues } from '@shared/annotationLook'
import type { ExportMark } from '@shared/exportMarks'
import { OPS, XHTML, childElements, isElement, parseXml, serializeXml } from './xml'

// Readable on every mark colour, whatever text colour the reading app uses.
const MARK_TEXT = '#1f1f1f'

export const refId = (mark: ExportMark): string => `dogear-ref-${mark.annotation.id}`
export const noteId = (mark: ExportMark): string => `dogear-note-${mark.annotation.id}`

// Chapter text. Every position is an offset into the text of the whole body, so a mark that
// crosses elements is one interval, and changing the DOM cannot move it.

interface Run {
  node: Node
  start: number
  end: number
  // False inside SVG or MathML, which cannot hold a span.
  paintable: boolean
}

interface Flow {
  text: string
  runs: Run[]
  edges: Map<Node, { start: number; end: number }>
}

// Elements whose text the reader does not see, so a selection does not include it.
const HIDDEN = new Set(['script', 'style', 'template', 'rp'])

function readFlow(body: Element): Flow {
  const runs: Run[] = []
  const edges: Flow['edges'] = new Map()
  let text = ''

  const visit = (node: Node, hidden: boolean): void => {
    const start = text.length

    if (node.nodeType === 3 || node.nodeType === 4) {
      if (!hidden && node.nodeValue) {
        text += node.nodeValue

        runs.push({
          node,
          start,
          end: text.length,
          paintable: node.parentNode?.namespaceURI === XHTML,
        })
      }
    } else if (isElement(node)) {
      const inside = hidden || HIDDEN.has(node.localName ?? '')

      for (const child of Array.from(node.childNodes)) visit(child, inside)
    }

    edges.set(node, { start, end: text.length })
  }

  visit(body, false)

  return { text, runs, edges }
}

// Resolves a CFI with foliate's own code, as the reader does.
function resolve(doc: Document, flow: Flow, cfi: ParsedCFI): { from: number; to: number } {
  const range = { from: NaN, to: NaN }

  const edge = (node: Node, side: 'start' | 'end'): number => {
    const found = flow.edges.get(node)

    if (!found) throw new Error('The position is outside the chapter text.')

    return found[side]
  }

  const at = (node: Node, offset = 0): number => {
    if (!isElement(node)) return Math.min(edge(node, 'start') + offset, edge(node, 'end'))

    const child = node.childNodes.item(offset)

    return child ? edge(child, 'start') : edge(node, 'end')
  }

  toRange<Node>(
    {
      documentElement: doc.documentElement!,
      createRange: () => ({
        setStart: (node, offset) => (range.from = at(node, offset)),
        setEnd: (node, offset) => (range.to = at(node, offset)),
        setStartBefore: (node) => (range.from = edge(node, 'start')),
        setStartAfter: (node) => (range.from = edge(node, 'end')),
        setEndBefore: (node) => (range.to = edge(node, 'start')),
        setEndAfter: (node) => (range.to = edge(node, 'end')),
      }),
    },
    cfi,
  )

  return range
}

// Places

// Where the link to a note goes: next to the character at `at`, or at the end of a chapter with no
// text, such as a picture.
type Anchor = { side: 'before' | 'after'; at: number } | { side: 'end'; at: number }

interface Place {
  mark: ExportMark
  from: number
  to: number
  anchor: Anchor
}

// A selection reads as the page shows it: line breaks between blocks, capitals from
// `text-transform` and no soft hyphens. The chapter has none of that, so compare the letters.
const letters = (text: string): string => text.replace(/[\s\p{Cf}]/gu, '').toUpperCase()

function locate(doc: Document, flow: Flow, mark: ExportMark, cfi: ParsedCFI): Place | null {
  const { mark: shape } = mark.annotation
  let { from, to } = resolve(doc, flow, cfi)

  if (shape.type !== 'highlight') {
    const next = flow.text.slice(from).search(/\S/)

    if (next >= 0) from += next

    const before = flow.text.slice(0, from).trimEnd().length

    const anchor: Anchor =
      next >= 0
        ? { side: 'before', at: from }
        : before
          ? { side: 'after', at: before }
          : { side: 'end', at: 0 }

    return { mark, from, to: from, anchor }
  }

  // The whitespace around a selection can belong to the blocks next to it.
  const selected = flow.text.slice(from, to)

  from += selected.length - selected.trimStart().length
  to = from + selected.trim().length

  if (from >= to || letters(selected) !== letters(shape.quote)) return null

  const paintable = flow.runs.some((run) => run.paintable && run.start < to && run.end > from)

  return mark.drawn && !paintable ? null : { mark, from, to, anchor: { side: 'after', at: to } }
}

// Drawing

const BLOCKS = new Set(
  (
    'address article aside blockquote body caption col colgroup dd details dialog div dl dt ' +
    'fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre ' +
    'section table tbody td tfoot th thead tr ul'
  ).split(' '),
)

// Whitespace between blocks holds no visible text, and most of their parents allow no span there.
const betweenBlocks = (text: string, parent: Node | null): boolean =>
  !text.trim() &&
  isElement(parent) &&
  childElements(parent).some((child) => BLOCKS.has(child.localName ?? ''))

interface Piece {
  start: number
  end: number
  node: Node
}

// Cuts every text node once, at the edges of all marks, and wraps the highlighted pieces.
function paint(doc: Document, flow: Flow, places: Place[]): Piece[] {
  const drawn = places.filter((place) => place.mark.drawn)
  const edges = places.flatMap((place) => [place.from, place.to, place.anchor.at])

  return flow.runs.flatMap((run) => {
    const parent = run.node.parentNode
    const inside = edges.filter((at) => at > run.start && at < run.end)
    const cuts = [...new Set([run.start, ...inside, run.end])].sort((a, b) => a - b)

    const pieces = cuts.slice(1).map((end, index): Piece => {
      const start = cuts[index]
      const text = flow.text.slice(start, end)
      const node = doc.createTextNode(text)

      // Places are in the order they were made, so the last one is the latest.
      const top = drawn.findLast((place) => place.from < end && place.to > start)

      if (!top || !run.paintable || betweenBlocks(text, parent)) return { start, end, node }

      const span = doc.createElementNS(XHTML, 'span')

      span.setAttribute(
        'style',
        `background-color:${colorValues[top.mark.annotation.color]};color:${MARK_TEXT}`,
      )

      span.appendChild(node)

      return { start, end, node: span }
    })

    if (pieces.length === 1 && !isElement(pieces[0].node)) return [{ ...pieces[0], node: run.node }]

    for (const piece of pieces) parent?.insertBefore(piece.node, run.node)

    parent?.removeChild(run.node)

    return pieces
  })
}

// A link cannot go inside another link, and SVG, MathML and ruby cannot hold one.
function outermost(node: Node, body: Element): Node {
  let host = node

  for (let parent = node.parentNode; parent && parent !== body; parent = parent.parentNode)
    if (
      isElement(parent) &&
      (parent.namespaceURI !== XHTML || ['a', 'button', 'ruby'].includes(parent.localName ?? ''))
    )
      host = parent

  return host
}

function noteLink(
  doc: Document,
  mark: ExportMark,
  number: number,
  { notesHref, epub3 }: ChapterContext,
): Element {
  const sup = doc.createElementNS(XHTML, 'sup')
  const link = doc.createElementNS(XHTML, 'a')

  sup.setAttribute('id', refId(mark))
  link.setAttribute('href', `${notesHref}#${noteId(mark)}`)
  if (epub3) link.setAttributeNS(OPS, 'epub:type', 'noteref')

  link.appendChild(doc.createTextNode(`[${number}]`))
  sup.appendChild(link)

  return sup
}

// Chapter

export interface ChapterContext {
  // The Notes chapter, relative to this one.
  notesHref: string
  epub3: boolean
  firstNumber: number
}

export interface Chapter {
  source: string
  // The marks whose note is in the chapter, in reading order, which is the order of their numbers.
  noted: ExportMark[]
  unplaced: ExportMark[]
}

export function annotateChapter(
  source: string,
  marks: { mark: ExportMark; cfi: ParsedCFI }[],
  context: ChapterContext,
): Chapter {
  const doc = parseXml(source, 'application/xhtml+xml')
  const root = doc.documentElement
  const body = root?.namespaceURI === XHTML ? childElements(root, 'body')[0] : undefined

  if (!body) throw new Error('The chapter has no text.')

  // Find every place before the first change, because a CFI counts the nodes of the original.
  const flow = readFlow(body)
  const places: Place[] = []
  const unplaced: ExportMark[] = []

  for (const { mark, cfi } of marks) {
    let place: Place | null = null

    try {
      place = locate(doc, flow, mark, cfi)
    } catch {
      // The CFI points at nothing in this chapter.
    }

    if (place) places.push(place)
    else unplaced.push(mark)
  }

  const pieces = paint(doc, flow, places)

  const noted = places
    .filter((place) => place.mark.comment !== null)
    .sort((a, b) => a.anchor.at - b.anchor.at || a.from - b.from)

  const links = noted.map((place, index) => ({
    anchor: place.anchor,
    link: noteLink(doc, place.mark, context.firstNumber + index, context),
  }))

  for (const { anchor, link } of links) {
    if (anchor.side === 'end') body.appendChild(doc.createElementNS(XHTML, 'p')).appendChild(link)

    if (anchor.side === 'before') {
      const host = outermost(pieces.find((piece) => piece.start === anchor.at)!.node, body)

      host.parentNode?.insertBefore(link, host)
    }
  }

  // Backwards, so the links of one place end up in the order of their numbers.
  for (const { anchor, link } of links.reverse())
    if (anchor.side === 'after') {
      const host = outermost(pieces.find((piece) => piece.end === anchor.at)!.node, body)

      host.parentNode?.insertBefore(link, host.nextSibling)
    }

  return { source: serializeXml(doc), noted: noted.map((place) => place.mark), unplaced }
}

import { XMLParser } from 'fast-xml-parser'
import { z } from 'zod'

type Scope = Record<string, string>

export interface XmlElement {
  name: string
  prefix: string
  scope: Scope
  attributes: Record<string, string>
  children: XmlElement[]
  text: string
  start: number
  end: number
}

export interface XmlEdit {
  start: number
  end: number
  text: string
}

// Parsing

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  captureMetaData: true,
  // Without this the parser leaves numeric references, such as &#233;, as they are written.
  htmlEntities: true,
})

// Typed as the wrapper object `Symbol`, but it is a symbol.
const position = XMLParser.getMetaDataSymbol() as symbol
const AttributesSchema = z.record(z.string(), z.string())
const PositionSchema = z.object({ startIndex: z.number(), endIndex: z.number() })

// Sloppy files use these prefixes without declaring them.
const wellKnown: Scope = {
  'xml:': 'http://www.w3.org/XML/1998/namespace',
  'dc:': 'http://purl.org/dc/elements/1.1/',
  'opf:': 'http://www.idpf.org/2007/opf',
}

function resolveName(written: string, scope: Scope, unprefixed = ''): string {
  const colon = written.indexOf(':') + 1
  const namespace = colon ? scope[written.slice(0, colon)] : unprefixed

  return namespace ? `{${namespace}}${written.slice(colon)}` : written
}

export function parseXml(source: string): XmlElement {
  return {
    name: '',
    prefix: '',
    scope: wellKnown,
    attributes: {},
    start: 0,
    end: source.length,
    ...readNodes(parser.parse(source), wellKnown),
  }
}

// The parser gives each node as an object with its tag as a key, the attributes under `:@` and the
// position under a symbol.
function readNodes(nodes: object[], outer: Scope): Pick<XmlElement, 'children' | 'text'> {
  const children: XmlElement[] = []
  let text = ''

  for (const node of nodes) {
    const [tag, inside] = Object.entries(node).find(([key]) => key !== ':@') ?? ['?']

    if (tag.startsWith('?')) continue

    if (tag === '#text') {
      text += String(inside)
      continue
    }

    const written = AttributesSchema.parse(Reflect.get(node, ':@') ?? {})
    const scope = { ...outer }

    for (const [key, value] of Object.entries(written))
      if (key === 'xmlns') scope[''] = value
      else if (key.startsWith('xmlns:')) scope[`${key.slice(6)}:`] = value

    const place = PositionSchema.parse(Reflect.get(node, position))
    const content = readNodes(inside, scope)

    text += content.text

    children.push({
      ...content,
      name: resolveName(tag, scope, scope['']),
      prefix: tag.slice(0, tag.indexOf(':') + 1),
      scope,
      // An attribute without a prefix has no namespace.
      attributes: Object.fromEntries(
        Object.entries(written).map(([key, value]) => [resolveName(key, scope), value]),
      ),
      start: place.startIndex,
      end: place.endIndex,
    })
  }

  return { children, text }
}

export function findAll(element: XmlElement, name: string): XmlElement[] {
  return element.children.flatMap((child) => [
    ...(child.name === name ? [child] : []),
    ...findAll(child, name),
  ])
}

// Editing

const openTag = /<[^\s/>]+(?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>/y

function openTagOf(source: string, element: XmlElement): string {
  openTag.lastIndex = element.start

  const tag = openTag.exec(source)?.[0]

  if (!tag) throw new Error('Unexpected XML tag.')

  return tag
}

export const removeElement = ({ start, end }: XmlElement): XmlEdit => ({ start, end, text: '' })

export function removeAttribute(source: string, element: XmlElement, name: string): XmlEdit[] {
  for (const match of openTagOf(source, element).matchAll(
    /\s+([^\s=]+)\s*=\s*(?:"[^"]*"|'[^']*')/g,
  )) {
    const start = element.start + match.index

    if (resolveName(match[1], element.scope) === name)
      return [{ start, end: start + match[0].length, text: '' }]
  }

  return []
}

export function insertFirst(source: string, element: XmlElement, markup: string): XmlEdit {
  const tag = openTagOf(source, element)
  const end = element.start + tag.length

  if (!tag.endsWith('/>')) return { start: end, end, text: markup }

  const written = /^<([^\s/>]+)/.exec(tag)?.[1]

  return { start: end - 2, end, text: `>${markup}</${written}>` }
}

export function applyEdits(source: string, edits: XmlEdit[]): string {
  let result = ''
  let from = 0

  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    // The same element can be listed twice, once on its own and once inside another.
    if (edit.start < from) continue

    result += source.slice(from, edit.start) + edit.text
    from = edit.end
  }

  return result + source.slice(from)
}

const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
}

// XML cannot hold most control characters, even escaped.
export const escapeXml = (text: string): string =>
  text
    .replace(/[^\t\n\r -\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/[&<>"]/g, (character) => escapes[character])

import { DOMParser, XMLSerializer, type Document, type Element, type Node } from '@xmldom/xmldom'

export const XHTML = 'http://www.w3.org/1999/xhtml'
export const OPS = 'http://www.idpf.org/2007/ops'

// Strict, because foliate shows a malformed chapter as HTML, where its CFIs count other nodes.
export function parseXml(
  source: string,
  type: 'application/xml' | 'application/xhtml+xml',
): Document {
  return new DOMParser({
    locator: false,
    normalizeLineEndings: (text) => text.replace(/\r\n?/g, '\n'),
    onError: (_level, message) => {
      if (!message.startsWith('Unicode replacement character')) throw new Error(message)
    },
  }).parseFromString(source, type)
}

// Writes its own declaration, because the source can name another encoding and the strict
// serializer takes none from the document.
export function serializeXml(doc: Document): string {
  const first = doc.firstChild

  if (first?.nodeType === 7 && first.nodeName === 'xml') doc.removeChild(first)

  const xml = new XMLSerializer().serializeToString(doc, { requireWellFormed: true })

  return `<?xml version="1.0" encoding="utf-8"?>\n${xml.trimStart()}`
}

export const isElement = (node: Node | null | undefined): node is Element => node?.nodeType === 1

export const childElements = (parent: Element, name?: string): Element[] =>
  Array.from(parent.childNodes)
    .filter(isElement)
    .filter((child) => !name || child.localName === name)

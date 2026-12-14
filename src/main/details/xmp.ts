import type { BookDetails } from '@shared/contracts'
import { pdfDescription } from './description'
import { foundDetails, type DetailName, type FoundDetails } from './found'
import {
  applyEdits,
  escapeXml,
  findAll,
  insertFirst,
  parseXml,
  removeAttribute,
  removeElement,
  type XmlElement,
} from './xml'

// The XMP packet of a PDF: RDF, with one element (or attribute) per property inside rdf:Description.

const namespaces = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  dc: 'http://purl.org/dc/elements/1.1/',
  prism: 'http://prismstandard.org/namespaces/basic/2.0/',
  xmp: 'http://ns.adobe.com/xap/1.0/',
  calibre: 'http://calibre-ebook.com/xmp-namespace',
  calibreSI: 'http://calibre-ebook.com/xmp-namespace-series-index',
}

type Prefix = keyof typeof namespaces

const full = (prefix: Prefix, local: string): string => `{${namespaces[prefix]}}${local}`

function property(
  prefix: Prefix,
  local: string,
  content: string,
  uses: Prefix[] = [],
  attributes = '',
): string {
  const declared = [prefix, ...uses].map((name) => ` xmlns:${name}="${namespaces[name]}"`).join('')

  return `<${prefix}:${local}${declared}${attributes}>${content}</${prefix}:${local}>`
}

const list = (local: string, kind: 'Alt' | 'Bag' | 'Seq', values: string[]): string => {
  const language = kind === 'Alt' ? ' xml:lang="x-default"' : ''
  const items = values.map((value) => `<rdf:li${language}>${escapeXml(value)}</rdf:li>`).join('')

  return property('dc', local, `<rdf:${kind}>${items}</rdf:${kind}>`, ['rdf'])
}

const properties: {
  details: DetailName[]
  name: string
  write: (details: BookDetails) => string | null
}[] = [
  {
    details: ['title'],
    name: full('dc', 'title'),
    write: ({ title }) => list('title', 'Alt', [title]),
  },
  {
    details: ['author'],
    name: full('dc', 'creator'),
    write: ({ author }) => author && list('creator', 'Seq', author.split(', ')),
  },
  {
    details: ['description'],
    name: full('dc', 'description'),
    write: ({ description }) => {
      const written = pdfDescription.write(description)

      return written && list('description', 'Alt', [written])
    },
  },
  {
    details: ['publisher'],
    name: full('dc', 'publisher'),
    write: ({ publisher }) => publisher && list('publisher', 'Bag', [publisher]),
  },
  {
    details: ['published'],
    name: full('dc', 'date'),
    write: ({ published }) => published && list('date', 'Seq', [published]),
  },
  {
    details: ['language'],
    name: full('dc', 'language'),
    write: ({ language }) => language && list('language', 'Bag', [language]),
  },
  {
    details: ['source_url'],
    name: full('dc', 'source'),
    write: ({ source_url }) => source_url && property('dc', 'source', escapeXml(source_url)),
  },
  {
    details: ['isbn'],
    name: full('prism', 'isbn'),
    write: ({ isbn }) => isbn && property('prism', 'isbn', escapeXml(isbn)),
  },
  {
    details: ['series', 'series_number'],
    name: full('calibre', 'series'),
    write: ({ series, series_number }) => {
      if (!series) return null

      const index =
        series_number === null
          ? ''
          : `<calibreSI:series_index>${series_number}</calibreSI:series_index>`

      return property(
        'calibre',
        'series',
        `<rdf:value>${escapeXml(series)}</rdf:value>${index}`,
        ['rdf', 'calibreSI'],
        ' rdf:parseType="Resource"',
      )
    },
  },
]

// Reading

const descriptions = (packet: XmlElement): XmlElement[] =>
  findAll(packet, full('rdf', 'RDF')).flatMap((rdf) =>
    rdf.children.filter((child) => child.name === full('rdf', 'Description')),
  )

// A property can repeat across descriptions.
function valuesOf(packet: XmlElement, name: string): string[] {
  return descriptions(packet).flatMap((description) => {
    const attribute = description.attributes[name]

    const elements = description.children
      .filter((child) => child.name === name)
      .flatMap((element) => {
        const items = findAll(element, full('rdf', 'li'))
        const language = `{${element.scope['xml:']}}lang`
        const fallback = items.find((item) => item.attributes[language] === 'x-default')

        if (fallback) return [fallback.text]

        return items.length ? items.map((item) => item.text) : [element.text]
      })

    return attribute === undefined ? elements : [attribute, ...elements]
  })
}

export function readXmp(source: string): FoundDetails {
  return detailsIn(parseXml(source))
}

function detailsIn(packet: XmlElement): FoundDetails {
  const first = (name: string): string | undefined => valuesOf(packet, name)[0]

  const series = descriptions(packet)
    .flatMap((description) => description.children)
    .find((child) => child.name === full('calibre', 'series'))

  return foundDetails({
    title: first(full('dc', 'title')),
    author: valuesOf(packet, full('dc', 'creator'))
      .map((creator) => creator.trim())
      .filter(Boolean)
      .join(', '),
    description: pdfDescription.read(first(full('dc', 'description'))),
    publisher: first(full('dc', 'publisher')),
    published: first(full('dc', 'date')),
    language: first(full('dc', 'language')),
    source_url: first(full('dc', 'source')),
    isbn: first(full('prism', 'isbn')),
    series: series && findAll(series, full('rdf', 'value'))[0]?.text,
    series_number: series && findAll(series, full('calibreSI', 'series_index'))[0]?.text,
  })
}

// Writing

const emptyPacket =
  '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="${namespaces.rdf}">` +
  '<rdf:Description rdf:about=""></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'

export function writeXmp(existing: string, details: BookDetails, now: Date): string {
  const source = existing.trim() ? existing : emptyPacket
  const packet = parseXml(source)
  const places = descriptions(packet)

  if (!places.length) throw new Error('The XMP packet has no description.')

  const found = detailsIn(packet)

  const replaced = [
    ...properties
      .filter(({ details: names }) => names.some((name) => found[name] !== details[name]))
      .map(({ name, write }) => ({ name, markup: write(details) ?? '' })),
    // Info's ModDate changes with the packet, and the two must agree.
    { name: full('xmp', 'ModifyDate'), markup: property('xmp', 'ModifyDate', now.toISOString()) },
  ]

  const removals = places.flatMap((place) =>
    replaced.flatMap(({ name }) => [
      ...removeAttribute(source, place, name),
      ...place.children.filter((child) => child.name === name).map(removeElement),
    ]),
  )

  const markup = replaced.map((item) => item.markup).join('')

  return applyEdits(source, [...removals, insertFirst(source, places[0], markup)])
}

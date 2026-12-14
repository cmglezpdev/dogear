import { strFromU8, strToU8 } from 'fflate'
import type { BookDetails } from '@shared/contracts'
import { containerPath, readArchive, writeArchive, type Archive } from '@main/epubArchive'
import { epubDescription } from './description'
import { detailNames, foundDetails, sameDetails, type DetailName, type FoundDetails } from './found'
import {
  applyEdits,
  escapeXml,
  findAll,
  insertFirst,
  parseXml,
  removeElement,
  type XmlElement,
} from './xml'

const opf = (local: string): string => `{http://www.idpf.org/2007/opf}${local}`
const dc = (local: string): string => `{http://purl.org/dc/elements/1.1/}${local}`

const textOf = (archive: Archive, name: string): string => {
  const entry = archive.get(name)

  if (!entry) throw new Error(`The EPUB has no ${name}.`)

  return new TextDecoder('utf-8', { fatal: true }).decode(entry.data)
}

function packagePath(archive: Archive): string {
  const [rootfile] = findAll(
    parseXml(textOf(archive, containerPath)),
    '{urn:oasis:names:tc:opendocument:xmlns:container}rootfile',
  )

  return rootfile?.attributes['full-path'] ?? ''
}

// Where each detail is

interface Package {
  metadata: XmlElement
  version: string
  found: FoundDetails
  holders: Record<DetailName, Holders>
  keepsIsbn: boolean
  ids: Set<string>
}

// A file can repeat a detail, and Dogear shows the first one. A new value replaces that one, and
// clearing the detail removes them all.
interface Holders {
  shown: XmlElement[]
  all: XmlElement[]
}

function readPackage(source: string): Package {
  const document = parseXml(source)
  const [root] = findAll(document, opf('package'))
  const [metadata] = root ? findAll(root, opf('metadata')) : []

  if (!metadata) throw new Error('The EPUB package has no metadata.')

  const all = (local: string): XmlElement[] => findAll(metadata, dc(local))
  const metas = findAll(metadata, opf('meta'))

  const named = (name: string): XmlElement[] =>
    metas.filter((meta) => meta.attributes.name === name)

  // An EPUB 3 describes an element with separate <meta refines="#id"> elements.
  const refinements = (element: XmlElement): XmlElement[] =>
    element.attributes.id
      ? metas.filter((meta) => meta.attributes.refines === `#${element.attributes.id}`)
      : []

  const refined = (element: XmlElement, property: string): string | undefined =>
    refinements(element)
      .find((meta) => meta.attributes.property === property)
      ?.text.trim()

  const holding = (elements: XmlElement[]): XmlElement[] =>
    elements.flatMap((element) => [element, ...refinements(element)])

  const holders = (elements: XmlElement[]): Holders => ({
    shown: holding(elements.slice(0, 1)),
    all: holding(elements),
  })

  const always = (elements: XmlElement[]): Holders => ({ shown: elements, all: elements })

  const titles = all('title')
  const creators = all('creator')
  const descriptions = all('description')
  const publishers = all('publisher')
  const languages = all('language')
  const links = all('source').filter((element) => /^\s*https?:/i.test(element.text))

  // An EPUB 2 can also date its creation and its last change.
  const dates = all('date').filter((element) =>
    [undefined, 'publication'].includes(element.attributes[opf('event')]),
  )

  // Embedded fonts can be scrambled with the identifier that the package calls unique, so that one
  // is never edited. An ISBN that a reader adds goes next to it and wins over it.
  const isbns = all('identifier').filter(
    (element) =>
      element.attributes[opf('scheme')]?.toUpperCase() === 'ISBN' ||
      /^\s*((urn:)?isbn:|97[89][-\s\d]{10,14}\s*$)/i.test(element.text),
  )

  const unique = root.attributes['unique-identifier']
  const ownIsbns = isbns.filter((element) => element.attributes.id !== unique)
  const keepsIsbn = ownIsbns.length < isbns.length

  // Clearing that ISBN leaves this note in the file instead.
  const noIsbn = named('dogear:no-isbn')

  const collections = metas.filter(
    (meta) =>
      meta.attributes.property === 'belongs-to-collection' &&
      (refined(meta, 'collection-type') ?? 'series') === 'series',
  )

  const [collection] = collections
  const [calibreSeries] = named('calibre:series')
  const [calibreIndex] = named('calibre:series_index')

  const found = foundDetails({
    title: titles[0]?.text,
    author: creators
      .map((creator) => creator.text.trim())
      .filter(Boolean)
      .join(', '),
    description: epubDescription.read(descriptions[0]?.text),
    publisher: publishers[0]?.text,
    published: dates[0]?.text,
    language: languages[0]?.text,
    source_url: links[0]?.text,
    isbn: (ownIsbns[0] ?? (noIsbn.length ? undefined : isbns[0]))?.text.replace(
      /^\s*(urn:)?isbn:/i,
      '',
    ),
    series: collection?.text ?? calibreSeries?.attributes.content,
    series_number: collection
      ? refined(collection, 'group-position')
      : calibreIndex?.attributes.content,
  })

  const calibre = [...named('calibre:series'), ...named('calibre:series_index')]
  const held = holders(collections)
  const series = { shown: [...held.shown, ...calibre], all: [...held.all, ...calibre] }

  return {
    metadata,
    version: root.attributes.version ?? '',
    found,
    holders: {
      title: always([...holding(titles.slice(0, 1)), ...named('calibre:title_sort')]),
      author: always(holding(creators)),
      description: holders(descriptions),
      publisher: holders(publishers),
      published: holders(dates),
      language: holders(languages),
      source_url: holders(links),
      isbn: always([...holding(ownIsbns), ...noIsbn]),
      series,
      series_number: series,
    },
    keepsIsbn,
    ids: idsIn(document),
  }
}

const idsIn = (element: XmlElement): Set<string> =>
  new Set([element.attributes.id, ...element.children.flatMap((child) => [...idsIn(child)])])

// Reading

export function readEpub(bytes: Uint8Array): FoundDetails {
  const archive = readArchive(bytes, (name) => name === containerPath || name.endsWith('.opf'))
  const entry = archive.get(packagePath(archive))

  if (!entry) throw new Error('The EPUB has no package document.')

  return readPackage(strFromU8(entry.data)).found
}

// Writing

// Everything outside <metadata> stays as it was: a reading position counts the children of <package>.
export function writeEpub(bytes: Uint8Array, details: BookDetails): Uint8Array {
  const archive = readArchive(bytes)
  const path = packagePath(archive)
  const source = textOf(archive, path)
  const { metadata, version, found, holders, keepsIsbn, ids } = readPackage(source)

  if (sameDetails(found, details)) return bytes

  const changed = (name: DetailName): boolean => found[name] !== details[name]

  const element = (name: DetailName, local: string, value: string | null): string =>
    changed(name) && value
      ? `<dc:${local} xmlns:dc="http://purl.org/dc/elements/1.1/">${escapeXml(value)}</dc:${local}>`
      : ''

  // New elements go first, because the first title is the book's title.
  const markup = [
    element('title', 'title', details.title),
    ...(details.author?.split(', ') ?? []).map((author) => element('author', 'creator', author)),
    element('description', 'description', epubDescription.write(details.description)),
    element('publisher', 'publisher', details.publisher),
    element('published', 'date', details.published),
    element('language', 'language', details.language),
    element('source_url', 'source', details.source_url),
    element('isbn', 'identifier', details.isbn && `urn:isbn:${details.isbn}`),
    changed('isbn') && !details.isbn && keepsIsbn
      ? `<${metadata.prefix}meta name="dogear:no-isbn" content="true"/>`
      : '',
    changed('series') || changed('series_number')
      ? seriesMarkup(details, metadata.prefix, version.startsWith('3'), ids)
      : '',
  ].join('')

  const edited = applyEdits(source, [
    ...detailNames.filter(changed).flatMap((name) => {
      // A series without a number is still shown.
      const cleared = details[name === 'series_number' ? 'series' : name] === null

      return holders[name][cleared ? 'all' : 'shown'].map(removeElement)
    }),
    insertFirst(source, metadata, markup),
  ])

  archive.set(path, { data: strToU8(edited), stored: false })

  const written = writeArchive(archive)

  if (readEpub(written).title !== details.title)
    throw new Error('The EPUB does not read back as written.')

  return written
}

function seriesMarkup(
  { series, series_number }: BookDetails,
  prefix: string,
  isEpub3: boolean,
  ids: Set<string>,
): string {
  if (!series) return ''

  const meta = (attributes: string, content: string): string =>
    `<${prefix}meta ${attributes}>${escapeXml(content)}</${prefix}meta>`

  if (!isEpub3)
    return (
      meta(`name="calibre:series" content="${escapeXml(series)}"`, '') +
      (series_number === null
        ? ''
        : meta(`name="calibre:series_index" content="${series_number}"`, ''))
    )

  let id = 'dogear-series'

  while (ids.has(id)) id += '-'

  return (
    meta(`property="belongs-to-collection" id="${id}"`, series) +
    meta(`refines="#${id}" property="collection-type"`, 'series') +
    (series_number === null
      ? ''
      : meta(`refines="#${id}" property="group-position"`, String(series_number)))
  )
}

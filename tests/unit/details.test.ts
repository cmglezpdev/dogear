import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { LibraryDatabase, migrations } from '@main/database'
import { Library } from '@main/library'
import { serveBook } from '@main/protocol'
import { BookIdSchema, detailsOf, type Book, type BookDetails } from '@shared/contracts'

let directory: string
let db: LibraryDatabase
let library: Library

const clock = { now: () => new Date('2026-03-01T10:00:00Z') }

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dogear-details-'))
  db = new LibraryDatabase(join(directory, 'dogear.db'), clock)
  library = new Library(db, directory)
})

afterEach(async () => {
  db.close()
  await rm(directory, { recursive: true, force: true })
})

const nothing: BookDetails = {
  title: '',
  author: null,
  description: null,
  publisher: null,
  published: null,
  language: null,
  source_url: null,
  series: null,
  series_number: null,
  isbn: null,
}

const everything: BookDetails = {
  title: 'Ñandú & "co" <b>bold</b> &amp; 日本 😀 (a\\)',
  author: 'Ada Example, Bo Sample',
  description: 'One paragraph.\n\nTwo & three < four.',
  publisher: 'The Weekly Build',
  published: '2026-03',
  language: 'pt-BR',
  source_url: 'https://example.com/issue?n=42&ref=mail',
  series: 'Tools & toys',
  series_number: 2.5,
  isbn: '978-0-306-40615-7',
}

// Fixtures

async function add(bytes: Uint8Array, name: string): Promise<Book> {
  const source = join(directory, name)

  await writeFile(source, bytes)

  return library.importFile(source)
}

const rdf = 'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"'
const dc = 'xmlns:dc="http://purl.org/dc/elements/1.1/"'

const xmpPacket = (attributes: string, properties: string): string =>
  `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF ${rdf}><rdf:Description rdf:about="" ${dc} xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:prism="http://prismstandard.org/namespaces/basic/2.0/" ${attributes}>${properties}</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`

const xmpTitle = (title: string): string =>
  `<dc:title><rdf:Alt><rdf:li xml:lang="de">Anders</rdf:li><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>`

// pdf-lib writes a cross-reference stream by default, and a table without object streams.
async function pdf({
  info = {},
  xmp,
  table = false,
}: {
  info?: Record<string, string>
  xmp?: string
  table?: boolean
} = {}): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false })

  for (let page = 1; page <= 3; page++) document.addPage([200, 300]).drawText(`Page ${page}`)

  if (Object.keys(info).length)
    document.context.trailerInfo.Info = document.context.register(
      document.context.obj(
        Object.fromEntries(
          Object.entries(info).map(([key, value]) => [key, PDFHexString.fromText(value)]),
        ),
      ),
    )

  if (xmp !== undefined)
    document.catalog.set(
      PDFName.of('Metadata'),
      document.context.register(
        document.context.flateStream(Buffer.from(xmp), { Type: 'Metadata', Subtype: 'XML' }),
      ),
    )

  return document.save({ useObjectStreams: !table })
}

function rc4(key: Uint8Array, input: Uint8Array): Uint8Array {
  const state = Array.from({ length: 256 }, (_, index) => index)

  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + state[i] + key[i % key.length]) % 256

    ;[state[i], state[j]] = [state[j], state[i]]
  }

  let i = 0
  let j = 0

  return input.map((byte) => {
    i = (i + 1) % 256

    j = (j + state[i]) % 256

    ;[state[i], state[j]] = [state[j], state[i]]

    return byte ^ state[(state[i] + state[j]) % 256]
  })
}

// A PDF that opens without a password but has an owner password, encrypted as PDF 1.3 describes.
async function lockedPdf(title: string): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false })
  const { context } = document
  const hex = (bytes: Uint8Array) => PDFHexString.of(Buffer.from(bytes).toString('hex'))
  const md5 = (...parts: Uint8Array[]) => createHash('md5').update(Buffer.concat(parts)).digest()

  const padding = Buffer.from(
    '28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a',
    'hex',
  )

  const owner = Buffer.alloc(32, 7)
  const id = Buffer.alloc(16, 9)
  const permissions = Buffer.alloc(4)

  permissions.writeInt32LE(-64)

  const key = md5(padding, owner, permissions, id).subarray(0, 5)

  document.addPage([200, 300])
  const info = context.nextRef()
  const infoKey = md5(key, Buffer.from([info.objectNumber, 0, 0, 0, 0])).subarray(0, 10)

  context.assign(info, context.obj({ Title: hex(rc4(infoKey, Buffer.from(title))) }))
  context.trailerInfo.Info = info
  context.trailerInfo.ID = context.obj([hex(id), hex(id)])

  context.trailerInfo.Encrypt = context.register(
    context.obj({
      Filter: 'Standard',
      V: 1,
      R: 2,
      O: hex(owner),
      U: hex(rc4(key, padding)),
      P: -64,
    }),
  )

  return document.save({ useObjectStreams: false })
}

const container =
  '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'

const opfAround = (metadata: string, version = '3.0'): string =>
  `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="${version}" unique-identifier="uid">\n  <!-- made by hand -->\n  <metadata ${dc} xmlns:opf="http://www.idpf.org/2007/opf">${metadata}</metadata>\n  <manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest>\n  <spine><itemref idref="c"/></spine>\n</package>`

function epub(metadata: string, version?: string): Uint8Array {
  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(container),
    'OPS/book.opf': strToU8(opfAround(metadata, version)),
    'OPS/c.xhtml': strToU8('<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>'),
    'OPS/font.otf': [new Uint8Array([0, 1, 2, 3, 255]), { level: 0 }],
  }

  return zipSync(files)
}

async function importedElsewhere(book: Book): Promise<Book> {
  const folder = await mkdtemp(join(directory, 'other-'))
  const other = new LibraryDatabase(join(folder, 'dogear.db'))

  try {
    return await new Library(other, folder).importFile(library.path(book.id))
  } finally {
    other.close()
  }
}

const opfOf = async (book: Book): Promise<string> =>
  strFromU8(unzipSync(await readFile(library.path(book.id)))['OPS/book.opf'])

// Import

test('a PDF gives its Info title, author and subject, and never a publication date', async () => {
  const book = await add(
    await pdf({
      info: {
        Title: ' Issue 42 ',
        Author: 'Ada Example',
        Subject: 'Small tools',
        CreationDate: 'D:20260101000000Z',
      },
    }),
    'print.pdf',
  )

  expect(detailsOf(book)).toEqual({
    ...nothing,
    title: 'Issue 42',
    author: 'Ada Example',
    description: 'Small tools',
  })

  expect(book).toMatchObject({ file_name: 'print.pdf', total_pages: 3 })
})

test('a PDF with only an XMP packet gives every detail, as elements or as attributes', async () => {
  const book = await add(
    await pdf({
      xmp: xmpPacket(
        'prism:isbn="0-306-40615-2" dc:source="https://example.com/a?b=1&amp;c=2"',
        `${xmpTitle('Only &amp; XMP')}<dc:creator><rdf:Seq><rdf:li>Ada</rdf:li><rdf:li>Bo</rdf:li></rdf:Seq></dc:creator><dc:description><rdf:Alt><rdf:li xml:lang="x-default">About</rdf:li></rdf:Alt></dc:description><dc:publisher><rdf:Bag><rdf:li>Press</rdf:li></rdf:Bag></dc:publisher><dc:date><rdf:Seq><rdf:li>2019-05-04T10:00:00Z</rdf:li></rdf:Seq></dc:date><dc:language><rdf:Bag><rdf:li>en-GB</rdf:li></rdf:Bag></dc:language><calibre:series xmlns:calibre="http://calibre-ebook.com/xmp-namespace" xmlns:calibreSI="http://calibre-ebook.com/xmp-namespace-series-index" rdf:parseType="Resource"><rdf:value>Saga</rdf:value><calibreSI:series_index>3.00</calibreSI:series_index></calibre:series>`,
      ),
    }),
    'xmp.pdf',
  )

  expect(detailsOf(book)).toEqual({
    title: 'Only & XMP',
    author: 'Ada, Bo',
    description: 'About',
    publisher: 'Press',
    published: '2019-05-04',
    language: 'en-GB',
    source_url: 'https://example.com/a?b=1&c=2',
    series: 'Saga',
    series_number: 3,
    isbn: '0-306-40615-2',
  })
})

test('XMP wins over Info unless it is blank, and a value that does not fit is dropped alone', async () => {
  const book = await add(
    await pdf({
      info: { Title: 'Info title', Author: 'Info author' },
      xmp: xmpPacket(
        'dc:source="urn:uuid:1" dc:language="not a language"',
        `${xmpTitle('XMP title')}<dc:creator><rdf:Seq><rdf:li> </rdf:li></rdf:Seq></dc:creator><dc:date><rdf:Seq><rdf:li>2021-02-31</rdf:li></rdf:Seq></dc:date><dc:publisher>${'x'.repeat(501)}</dc:publisher>`,
      ),
    }),
    'both.pdf',
  )

  expect(detailsOf(book)).toEqual({
    ...nothing,
    title: 'XMP title',
    author: 'Info author',
    published: '2021-02',
  })
})

test('blank XMP creators are skipped, and only blank ones leave the author to Info', async () => {
  const creators = (...names: string[]): string =>
    xmpPacket(
      '',
      `<dc:creator><rdf:Seq>${names.map((name) => `<rdf:li>${name}</rdf:li>`).join('')}</rdf:Seq></dc:creator>`,
    )

  const info = { Author: 'Info author' }
  const blank = await add(await pdf({ info, xmp: creators('', ' ') }), 'blank.pdf')
  const mixed = await add(await pdf({ info, xmp: creators(' Ada ', '', 'Bo') }), 'mixed.pdf')

  expect(blank.author).toBe('Info author')
  expect(mixed.author).toBe('Ada, Bo')
})

test('a PDF description is plain text, unless it is the HTML that calibre writes', async () => {
  const plain = await add(
    await pdf({ info: { Subject: 'Use <code> &amp; literally.' } }),
    'plain.pdf',
  )

  const html = await add(
    await pdf({ info: { Subject: '<div><p>One &amp; <i>two</i></p><p>Three</p></div>' } }),
    'calibre.pdf',
  )

  expect(plain.description).toBe('Use <code> &amp; literally.')
  expect(html.description).toBe('One & two\nThree')
})

test('a PDF that is locked against changes still gives its title and pages', async () => {
  const book = await add(await lockedPdf('Locked report'), 'scan-0042.pdf')

  expect(book).toMatchObject({ title: 'Locked report', total_pages: 1 })
})

test('an EPUB 3 gives its details, with HTML turned into plain text', async () => {
  const book = await add(
    epub(
      '<dc:identifier id="uid">urn:uuid:1</dc:identifier><dc:identifier>urn:isbn:9780306406157</dc:identifier><dc:title>Main</dc:title><dc:title>Subtitle</dc:title><dc:creator>Ada</dc:creator><dc:creator>Bo</dc:creator><dc:description>&lt;p&gt;One &amp;amp; two&lt;/p&gt;&lt;p&gt;Three&lt;script&gt;&lt;/p&gt;</dc:description><dc:publisher>Press</dc:publisher><dc:date>2011-03-24T00:00:00+00:00</dc:date><dc:language>es</dc:language><dc:source>urn:isbn:1</dc:source><dc:source>http://example.com/book</dc:source><meta property="belongs-to-collection" id="s">Saga</meta><meta refines="#s" property="collection-type">series</meta><meta refines="#s" property="group-position">1.5</meta>',
    ),
    'three.epub',
  )

  expect(detailsOf(book)).toEqual({
    title: 'Main',
    author: 'Ada, Bo',
    description: 'One & two\nThree',
    publisher: 'Press',
    published: '2011-03-24',
    language: 'es',
    source_url: 'http://example.com/book',
    series: 'Saga',
    series_number: 1.5,
    isbn: '9780306406157',
  })
})

test('a title written with character references is decoded once', async () => {
  const title = 'Caf&#233; &#x1F600; &amp;#233;'
  const fromEpub = await add(epub(`<dc:title>${title}</dc:title>`), 'references.epub')
  const fromPdf = await add(await pdf({ xmp: xmpPacket('', xmpTitle(title)) }), 'references.pdf')

  expect(fromEpub.title).toBe('Café 😀 &#233;')
  expect(fromPdf.title).toBe('Café 😀 &#233;')
})

test("an EPUB 2 gives its publication date, its ISBN scheme and calibre's series", async () => {
  const book = await add(
    epub(
      '<dc:identifier id="uid" opf:scheme="uuid">1</dc:identifier><dc:identifier opf:scheme="ISBN">0306406152</dc:identifier><dc:title>Two</dc:title><dc:date opf:event="modification">2020-01-01</dc:date><dc:date opf:event="publication">1999</dc:date><meta name="calibre:series" content="Saga &amp; co"/><meta name="calibre:series_index" content="2.0"/>',
      '2.0',
    ),
    'two.epub',
  )

  expect(detailsOf(book)).toEqual({
    ...nothing,
    title: 'Two',
    published: '1999',
    series: 'Saga & co',
    series_number: 2,
    isbn: '0306406152',
  })
})

// Saving into a PDF

test.each([
  ['a cross-reference table', true],
  ['a cross-reference stream', false],
])('saving appends every detail to a PDF with %s', async (_, table) => {
  const original = await pdf({ table, info: { Title: 'Old', Keywords: 'kept' } })
  const book = await add(original, 'issue.pdf')
  const saved = await library.saveDetails(book.id, everything)

  expect(saved).toEqual({ book: { ...book, ...everything }, file: 'written' })
  expect(db.require(book.id)).toEqual(saved.book)

  const first = await readFile(library.path(book.id))

  expect(first.subarray(0, original.length)).toEqual(Buffer.from(original))

  // A strict parser needs the new cross-reference section in the form of the old one.
  expect(/\nxref\n/.test(first.toString('latin1', original.length))).toBe(table)

  expect(detailsOf(await importedElsewhere(book))).toEqual(everything)

  const parsed = await PDFDocument.load(first, { updateMetadata: false })

  expect(parsed.getTitle()).toBe(everything.title)
  expect(parsed.getKeywords()).toBe('kept')
  expect(parsed.getModificationDate()).toEqual(clock.now())

  const cleared = { ...nothing, title: 'Second' }

  expect((await library.saveDetails(book.id, cleared)).file).toBe('written')

  const second = await readFile(library.path(book.id))

  expect(second.subarray(0, first.length)).toEqual(first)
  expect(await importedElsewhere(book)).toMatchObject({ ...cleared, total_pages: 3 })

  expect((await PDFDocument.load(second, { updateMetadata: false })).getAuthor()).toBeUndefined()
  expect(await readdir(join(library.folder, book.id))).toEqual(['book.pdf'])
})

test('saving keeps the rest of an XMP packet, and saving the same again writes nothing', async () => {
  const xmp = xmpPacket(
    'xmp:CreatorTool="Scribe" prism:isbn="0306406152"',
    `<xmp:Rating>4</xmp:Rating>${xmpTitle('Old')}`,
  )

  const book = await add(await pdf({ info: { Title: 'Stale' }, xmp }), 'xmp.pdf')

  await library.saveDetails(book.id, { ...nothing, title: 'New' })

  const bytes = await readFile(library.path(book.id))
  const packet = bytes.toString('utf8', bytes.lastIndexOf('<?xpacket begin'))

  expect(packet).toContain('xmp:CreatorTool="Scribe"')
  expect(packet).toContain('<xmp:Rating>4</xmp:Rating>')
  expect(packet).not.toContain('0306406152')
  expect(packet).not.toContain('Old')
  expect((await PDFDocument.load(bytes, { updateMetadata: false })).getTitle()).toBe('New')

  expect((await library.saveDetails(book.id, { ...nothing, title: 'New' })).file).toBe('written')
  expect(await readFile(library.path(book.id))).toEqual(bytes)
})

async function certifiedPdf(): Promise<Uint8Array> {
  const document = await PDFDocument.load(await pdf({ info: { Title: 'Certified' } }))
  const { context } = document

  const signature = context.register(
    context.obj({
      Type: 'Sig',
      Reference: [{ TransformMethod: 'DocMDP', TransformParams: { P: 2, V: '1.2' } }],
    }),
  )

  document.catalog.set(PDFName.of('Perms'), context.obj({ DocMDP: signature }))

  return document.save()
}

test('a locked PDF and a broken one keep their bytes, and the details are still saved', async () => {
  const locked = await add(await lockedPdf('Locked report'), 'locked.pdf')
  const certified = await add(await certifiedPdf(), 'certified.pdf')
  const broken = await add(strToU8('%PDF-1.7\nnot a document'), 'broken.pdf')

  const moved = await add(
    Buffer.from(
      Buffer.from(await pdf({ table: true }))
        .toString('latin1')
        .replace(/startxref\n\d+/, 'startxref\n3'),
      'latin1',
    ),
    'moved.pdf',
  )

  for (const [book, file] of [
    [locked, 'locked'],
    [certified, 'locked'],
    [broken, 'failed'],
    [moved, 'failed'],
  ] as const) {
    const before = await readFile(library.path(book.id))

    expect(await library.saveDetails(book.id, everything)).toMatchObject({ file, book: everything })
    expect(db.require(book.id)).toMatchObject(everything)
    expect(await readFile(library.path(book.id))).toEqual(before)
    expect(await readdir(join(library.folder, book.id))).toEqual(['book.pdf'])
  }
})

// Saving into an EPUB

test.each(['2.0', '3.0'])('saving writes every detail into an EPUB %s', async (version) => {
  const original = epub(
    '<dc:identifier id="uid">urn:isbn:9780000000002</dc:identifier><dc:title id="t">Old</dc:title><meta refines="#t" property="file-as">Old, The</meta><dc:title>Subtitle</dc:title><dc:creator id="a" opf:role="aut">Ada</dc:creator><dc:contributor>Editor</dc:contributor><dc:rights>Free</dc:rights>',
    version,
  )

  const book = await add(original, 'book.epub')

  expect(await library.saveDetails(book.id, everything)).toEqual({
    book: { ...book, ...everything },
    file: 'written',
  })

  expect(detailsOf(await importedElsewhere(book))).toEqual(everything)

  // Fonts are scrambled with the unique identifier, and positions count the children of <package>.
  const opf = await opfOf(book)

  expect(opf).toContain('<dc:identifier id="uid">urn:isbn:9780000000002</dc:identifier>')
  expect(opf).toContain('<dc:title>Subtitle</dc:title>')
  expect(opf).toContain('<dc:contributor>Editor</dc:contributor><dc:rights>Free</dc:rights>')
  expect(opf).not.toContain('Old')

  const around = (text: string): string => text.replace(/<metadata.*<\/metadata>/s, '')

  expect(around(opf)).toBe(around(opfAround('')).replace('version="3.0"', `version="${version}"`))

  const others = (bytes: Uint8Array) => {
    const compression: Record<string, number> = {}

    const files = unzipSync(bytes, {
      filter: (file) => {
        compression[file.name] = file.compression

        return file.name !== 'OPS/book.opf'
      },
    })

    return { files, compression }
  }

  expect(others(await readFile(library.path(book.id)))).toEqual(others(original))

  expect((await readFile(library.path(book.id))).toString('latin1', 30, 58)).toBe(
    'mimetypeapplication/epub+zip',
  )

  // Clearing
  const cleared = { ...nothing, title: 'Second' }

  expect((await library.saveDetails(book.id, cleared)).file).toBe('written')

  expect(detailsOf(await importedElsewhere(book))).toEqual(cleared)
})

test('saving keeps the file names that an EPUB wrote as UTF-8 without saying so', async () => {
  const source = Buffer.from(
    zipSync({ ...unzipSync(epub('<dc:title>Old</dc:title>')), 'OPS/capítulo.xhtml': strToU8('x') }),
  )

  // Clear the UTF-8 flag (bit 11) of every local and central header
  for (const [signature, flags] of [
    ['PK\u0003\u0004', 6],
    ['PK\u0001\u0002', 8],
  ] as const)
    for (let at = source.indexOf(signature); at >= 0; at = source.indexOf(signature, at + 4))
      source[at + flags + 1] &= ~0x08

  const book = await add(source, 'names.epub')

  expect((await library.saveDetails(book.id, everything)).file).toBe('written')

  expect(Object.keys(unzipSync(await readFile(library.path(book.id))))).toContain(
    'OPS/capítulo.xhtml',
  )
})

test('changing one detail leaves the others in an EPUB as they were written', async () => {
  const kept =
    '<dc:creator id="a" opf:role="aut" opf:file-as="Tolkien">Tolkien, J. R. R.</dc:creator><dc:description>&lt;p&gt;Rich&lt;/p&gt;</dc:description><dc:date>1937-09-21T00:00:00Z</dc:date>'

  const book = await add(epub(`<dc:title>Hobit</dc:title>${kept}`, '2.0'), 'hobbit.epub')

  await library.saveDetails(book.id, { ...detailsOf(book), title: 'The Hobbit' })

  expect(await opfOf(book)).toContain(kept)
})

test.each([
  ['PDF', 'book.pdf', () => pdf()],
  ['EPUB', 'book.epub', async () => epub('<dc:title>Old</dc:title>')],
])(
  'a description that looks like HTML comes back from %s as it was typed',
  async (_, name, make) => {
    const book = await add(await make(), name)

    for (const description of [
      'Use <code> literally.',
      'AT&amp;T, not AT&T',
      '<p>Not a paragraph</p>\n\n<b>Second line',
    ]) {
      const details = { ...nothing, title: 'New', description }

      expect((await library.saveDetails(book.id, details)).file).toBe('written')
      expect(detailsOf(await importedElsewhere(book))).toEqual(details)

      const bytes = await readFile(library.path(book.id))

      await library.saveDetails(book.id, details)
      expect(await readFile(library.path(book.id))).toEqual(bytes)
    }
  },
)

test('clearing an ISBN that is also the unique identifier of an EPUB lasts', async () => {
  const unique = '<dc:identifier id="uid">urn:isbn:9780000000002</dc:identifier>'
  const title = '<dc:title>Book</dc:title>'
  const own = '<dc:identifier>urn:isbn:9780306406157</dc:identifier>'

  for (const bytes of [
    epub(unique + title),
    epub(unique + title, '2.0'),
    epub(unique + title + own),
  ]) {
    const book = await add(bytes, 'book.epub')
    const { isbn } = book

    expect(isbn).not.toBeNull()

    await library.saveDetails(book.id, { ...detailsOf(book), isbn: null })
    expect(await opfOf(book)).toContain(unique)
    expect(await opfOf(book)).not.toContain(own)
    expect((await importedElsewhere(book)).isbn).toBeNull()

    await library.saveDetails(book.id, { ...detailsOf(book), title: 'Renamed', isbn: null })
    expect((await importedElsewhere(book)).isbn).toBeNull()

    await library.saveDetails(book.id, { ...detailsOf(book), isbn })
    expect((await importedElsewhere(book)).isbn).toBe(isbn)
    expect(await opfOf(book)).not.toContain('dogear:')
  }
})

const repeated =
  '<dc:title>Twice</dc:title><dc:description>A</dc:description><dc:description>B</dc:description><dc:publisher>A</dc:publisher><dc:publisher>B</dc:publisher><dc:date>2001</dc:date><dc:date>2002</dc:date><dc:language>en</dc:language><dc:language id="l">fr</dc:language><meta refines="#l" property="role">second</meta><dc:source>https://a.example</dc:source><dc:source>urn:kept</dc:source><dc:source>https://b.example</dc:source><meta property="belongs-to-collection" id="s1">A</meta><meta refines="#s1" property="group-position">1</meta><meta property="belongs-to-collection" id="s2">B</meta><meta refines="#s2" property="group-position">2</meta><meta property="belongs-to-collection" id="s3">Box</meta><meta refines="#s3" property="collection-type">set</meta>'

test('clearing a detail that an EPUB repeats removes every one', async () => {
  const book = await add(epub(repeated), 'twice.epub')
  const cleared = { ...nothing, title: 'Twice' }

  await library.saveDetails(book.id, cleared)
  expect(detailsOf(await importedElsewhere(book))).toEqual(cleared)

  const opf = await opfOf(book)

  expect(opf).not.toContain('refines="#l"')
  expect(opf).not.toContain('refines="#s2"')
  expect(opf).toContain('<dc:source>urn:kept</dc:source>')
  expect(opf).toContain('<meta refines="#s3" property="collection-type">set</meta>')
})

test('changing a detail that an EPUB repeats keeps the others', async () => {
  const book = await add(epub(repeated), 'twice.epub')

  await library.saveDetails(book.id, { ...detailsOf(book), language: 'de', series_number: null })

  const opf = await opfOf(book)

  expect(opf).not.toContain('>en<')
  expect(opf).toContain('<dc:language id="l">fr</dc:language>')
  expect(opf).toContain('<meta property="belongs-to-collection" id="s2">B</meta>')
  expect(await importedElsewhere(book)).toMatchObject({ language: 'de', series: 'A' })
})

test.each(["id='dogear-series'", 'id="dogear&#45;series"'])(
  'a new series never takes the id of an element written as %s',
  async (id) => {
    const book = await add(
      epub(`<dc:title>Ids</dc:title><dc:creator ${id}>Ada</dc:creator>`),
      'ids.epub',
    )

    await library.saveDetails(book.id, { ...detailsOf(book), series: 'Saga', series_number: 1 })

    expect(await opfOf(book)).toContain('id="dogear-series-"')
    expect(await importedElsewhere(book)).toMatchObject({ series: 'Saga', series_number: 1 })
  },
)

// The library around an edited file

test('importing the original again returns the edited book', async () => {
  for (const fixture of ['walk.pdf', 'garden.epub']) {
    const source = resolve('tests/fixtures', fixture)
    const { id } = await library.importFile(source)
    const { book } = await library.saveDetails(id, { ...nothing, title: `Edited ${fixture}` })
    const bytes = await readFile(library.path(id))

    expect(await library.importFile(source)).toEqual(book)
    expect(await readFile(library.path(id))).toEqual(bytes)
  }

  expect(db.list()).toHaveLength(2)
})

test('concurrent saves end on the last one, in the database and in the file', async () => {
  const book = await library.importFile(resolve('tests/fixtures/walk.pdf'))

  const results = await Promise.all(
    ['One', 'Two', 'Three'].map((title) => library.saveDetails(book.id, { ...nothing, title })),
  )

  expect(results.map((result) => result.file)).toEqual(['written', 'written', 'written'])
  expect(db.require(book.id).title).toBe('Three')
  expect(await importedElsewhere(book)).toMatchObject({ title: 'Three', total_pages: 8 })
})

test('a response that started before a save ends with the bytes it promised', async () => {
  const book = await library.importFile(resolve('tests/fixtures/walk.pdf'))
  const original = await readFile(library.path(book.id))
  const response = await serveBook(new Request(`dogear://book/${book.id}`), library)

  await library.saveDetails(book.id, everything)

  expect(response.headers.get('Content-Length')).toBe(String(original.length))
  expect(Buffer.from(await response.arrayBuffer())).toEqual(original)
})

// Books imported before details

function forgetDetails(changes = ''): void {
  const raw = new DatabaseSync(join(directory, 'dogear.db'))

  raw.exec(
    `UPDATE books SET description = NULL, publisher = NULL, published = NULL, language = NULL, details_read = 0${changes}`,
  )

  raw.close()
}

const spanish =
  '<dc:title>Found title</dc:title><dc:creator>Found author</dc:creator><dc:language>es</dc:language>'

test('older books get what their file says, only where they have nothing', async () => {
  const book = await add(epub(spanish), 'my book.epub')

  forgetDetails(", title = 'my book', author = 'Kept author'")
  await library.readMissingDetails()

  expect(db.require(book.id)).toMatchObject({
    title: 'Found title',
    author: 'Kept author',
    language: 'es',
  })

  forgetDetails(", title = 'Kept title'")
  await library.readMissingDetails()
  expect(db.require(book.id)).toMatchObject({ title: 'Kept title', language: 'es' })

  await library.saveDetails(book.id, { ...nothing, title: 'Mine' })
  await library.readMissingDetails()
  expect(detailsOf(db.require(book.id))).toEqual({ ...nothing, title: 'Mine' })
})

test('reading an older book never replaces what was saved meanwhile', async () => {
  const book = await add(epub(spanish), 'my book.epub')

  forgetDetails(", title = 'my book'")

  const reading = library.readMissingDetails()

  await library.saveDetails(book.id, { ...nothing, title: 'my book' })
  await reading

  expect(detailsOf(db.require(book.id))).toEqual({ ...nothing, title: 'my book' })
})

test('asking for an older book waits until its details are read', async () => {
  const book = await add(epub(spanish), 'my book.epub')

  forgetDetails(", title = 'my book'")
  expect(await library.book(book.id)).toMatchObject({ title: 'Found title', language: 'es' })
})

test('an older book whose file is gone is read once and keeps its record', async () => {
  const book = await add(epub(spanish), 'my book.epub')

  forgetDetails()
  await rm(library.path(book.id))
  await library.readMissingDetails()

  expect(db.unreadDetails()).toEqual([])
  expect(db.require(book.id)).toMatchObject({ title: 'Found title', language: null })
})

test('migration 7 keeps older books, and makes titles and authors that are too long fit', () => {
  const path = join(directory, 'old.db')
  const old = new DatabaseSync(path)

  for (const migration of migrations.slice(0, 6)) old.exec(migration)
  old.exec('PRAGMA user_version = 6')

  const insert = old.prepare(
    "INSERT INTO books (id,format,title,author,file_name,added_at,progress) VALUES (?, 'pdf', ?, ?, 'old.pdf', '2026-01-01', 0.5)",
  )

  insert.run('a'.repeat(64), 'Previous book', 'Ada')
  insert.run('b'.repeat(64), '😀'.repeat(600), 'x'.repeat(5000))
  insert.run('c'.repeat(64), ' ', null)
  insert.run('e'.repeat(64), '本'.repeat(300), '本'.repeat(500))
  insert.run('f'.repeat(64), `${'x'.repeat(499)}😀`, null)
  insert.run('0'.repeat(64), ' old ', ' ')
  insert.run('d'.repeat(64), '\t\u00a0\u3000\ufeff', null)
  old.close()

  const upgraded = new LibraryDatabase(path)
  const at = (letter: string): Book => upgraded.require(BookIdSchema.parse(letter.repeat(64)))

  try {
    expect(at('a')).toMatchObject({
      ...nothing,
      title: 'Previous book',
      author: 'Ada',
      progress: 0.5,
    })

    expect(at('b').title).toMatch(/^(😀)+$/u)
    expect(at('b').author).toMatch(/^x+$/)
    expect(at('c').title).toBe('old.pdf')
    expect(at('d').title).toBe('old.pdf')
    expect(at('e')).toMatchObject({ title: '本'.repeat(300), author: '本'.repeat(500) })
    expect(at('f').title).toBe('x'.repeat(499))
    expect(upgraded.list()).toHaveLength(7)
    expect(upgraded.unreadDetails()).toHaveLength(7)

    upgraded.fillDetails(
      BookIdSchema.parse('0'.repeat(64)),
      { ...nothing, title: 'Found', author: 'Ada' },
      null,
    )

    expect(at('0')).toMatchObject({ title: 'Found', author: 'Ada' })
  } finally {
    upgraded.close()
  }
})

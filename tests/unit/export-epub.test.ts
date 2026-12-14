import { expect, test } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { exportEpub } from '@main/export/epub'
import type { Details } from '@main/export/details'
import type { ExportMark } from '@shared/exportMarks'
import type { Annotation } from '@shared/contracts'
import { epubHighlight, epubNote } from './exportFixtures'

const held: Details = { title: 'The garden', author: 'Ana, Luis' }

const xhtml = (body: string): string =>
  `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter</title></head><body>${body}</body></html>`

interface BookOptions {
  version?: string
  opf?: string
  metadata?: string
  files?: Record<string, string>
}

// Chapters are manifest hrefs, relative to the package file.
function book(chapters: Record<string, string>, options: BookOptions = {}): Uint8Array {
  const opf = options.opf ?? 'EPUB/content.opf'
  const folder = opf.slice(0, opf.lastIndexOf('/') + 1)
  const hrefs = Object.keys(chapters)

  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      `<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="${opf}" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    ),
    [opf]: strToU8(
      `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="${options.version ?? '3.0'}" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">${options.metadata ?? '<dc:title>The garden</dc:title><dc:creator>Ana</dc:creator><dc:creator>Luis</dc:creator>'}</metadata><manifest>${hrefs.map((href, i) => `<item id="c${i}" href="${href}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${hrefs.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`,
    ),
    'EPUB/picture.jpg': new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]),
  }

  for (const [href, source] of Object.entries(chapters))
    files[folder + decodeURIComponent(href)] = strToU8(source)

  for (const [name, text] of Object.entries(options.files ?? {})) files[name] = strToU8(text)

  return zipSync(files)
}

const drawn = (annotation: Annotation): ExportMark => ({
  annotation,
  drawn: annotation.mark.type === 'highlight',
  comment: annotation.mark.type === 'note' ? annotation.body : annotation.body || null,
})

function write(bytes: Uint8Array, marks: ExportMark[], details: Details | null = null) {
  const output = exportEpub({ bytes, marks, details, fallbackTitle: 'garden' })

  if (!output.bytes) throw new Error('Nothing was written.')

  const entries = unzipSync(output.bytes)

  return {
    ...output,
    bytes: output.bytes,
    entries,
    text: (name: string): string => strFromU8(entries[name]),
  }
}

const body = (source: string): string => source.slice(source.indexOf('<body>') + 6, -14)

const span = (text: string, color = '#f1cc43'): string =>
  `<span style="background-color:${color};color:#1f1f1f">${text}</span>`

// Highlights

test('a highlight crosses inline tags, entities and paragraphs', () => {
  const source = book({
    'one.xhtml': xhtml(
      '<h1>Start</h1>\n<p>Salt &amp; <em>pepper</em> <b>caf&#233;</b></p>\n<p>Next&#160;line here</p>',
    ),
  })

  const mark = epubHighlight('epubcfi(/6/2!/4,/4/1:2,/6/1:9)', 'lt & pepper café\n\nNext line')
  const { text, unplaced } = write(source, [drawn(mark)])

  expect(unplaced).toBe(0)

  expect(body(text('EPUB/one.xhtml'))).toBe(
    `<h1>Start</h1>\n<p>Sa${span('lt &amp; ')}<em>${span('pepper')}</em>${span(' ')}<b>${span('café')}</b></p>\n<p>${span('Next line')} here</p>`,
  )
})

test('the later of two overlapping highlights wins, and no span is empty', () => {
  const source = book({ 'one.xhtml': xhtml('<p>one two three four</p>') })
  const first = epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:13)', 'one two three')
  const second = epubHighlight('epubcfi(/6/2!/4/2,/1:4,/1:18)', 'two three four', { color: 'blue' })
  const { text } = write(source, [drawn(first), drawn(second)])

  expect(body(text('EPUB/one.xhtml'))).toBe(
    `<p>${span('one ')}${span('two three', '#78a9e5')}${span(' four', '#78a9e5')}</p>`,
  )
})

test('a quote as the page shows it matches: capitals, soft hyphens and hidden ruby marks', () => {
  const source = book({
    'one.xhtml': xhtml(
      '<h1>The gar&#173;den</h1><p><ruby>漢<rp>(</rp><rt>kan</rt><rp>)</rp></ruby></p>',
    ),
  })

  const marks = [
    epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:11)', 'THE GARDEN'),
    epubHighlight('epubcfi(/6/2!/4/4/2,/1:0,/4/1:3)', '漢\nkan'),
  ]

  expect(write(source, marks.map(drawn)).unplaced).toBe(0)
})

// Notes

test('comments become numbered links to a Notes chapter, in reading order', () => {
  const source = book({
    'one.xhtml': xhtml('<p>alpha beta</p>'),
    'two.xhtml': xhtml('<p>gamma delta</p>'),
  })

  const last = epubHighlight('epubcfi(/6/4!/4/2,/1:0,/1:5)', 'gamma', { body: 'On <gamma>' })
  const second = epubNote('epubcfi(/6/2!/4/2/1:6)', '')
  const first = epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:5)', 'alpha', { body: 'One\nTwo' })
  const { text } = write(source, [last, second, first].map(drawn))

  const ref = (id: string, number: number): string =>
    `<sup id="dogear-ref-${id}"><a href="dogear-notes.xhtml#dogear-note-${id}" xmlns:epub="http://www.idpf.org/2007/ops" epub:type="noteref">[${number}]</a></sup>`

  expect(body(text('EPUB/one.xhtml'))).toBe(
    `<p>${span('alpha')}${ref(first.id, 1)} ${ref(second.id, 2)}beta</p>`,
  )

  expect(body(text('EPUB/two.xhtml'))).toBe(`<p>${span('gamma')}${ref(last.id, 3)} delta</p>`)

  expect(text('EPUB/dogear-notes.xhtml')).toContain(
    `<div id="dogear-note-${first.id}" epub:type="footnote"><p><a href="one.xhtml#dogear-ref-${first.id}">[1]</a> “alpha”</p><p>One<br/>Two</p></div>
<div id="dogear-note-${second.id}" epub:type="footnote"><p><a href="one.xhtml#dogear-ref-${second.id}">[2]</a> <em>Sticky note</em></p></div>
<div id="dogear-note-${last.id}" epub:type="footnote"><p><a href="two.xhtml#dogear-ref-${last.id}">[3]</a> “gamma”</p><p>On &lt;gamma&gt;</p></div>`,
  )

  expect(text('EPUB/content.opf')).toContain(
    '<item id="dogear-notes" href="dogear-notes.xhtml" media-type="application/xhtml+xml"/></manifest>',
  )

  expect(text('EPUB/content.opf')).toContain('<itemref idref="dogear-notes"/></spine>')
})

test('a comment without its highlight keeps its link, and only the link', () => {
  const source = book({ 'one.xhtml': xhtml('<p>alpha beta</p>') })
  const mark = epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:5)', 'alpha', { body: 'Note' })
  const { text } = write(source, [{ ...drawn(mark), drawn: false }])

  expect(body(text('EPUB/one.xhtml'))).toMatch(/^<p>alpha<sup .*<\/sup> beta<\/p>$/)
})

test('a note on a link goes after the link', () => {
  const source = book({
    'one.xhtml': xhtml('<p><a href="two.xhtml">alpha <i>beta</i></a> end</p>'),
  })

  const mark = epubHighlight('epubcfi(/6/2!/4/2/2,/1:0,/1:5)', 'alpha', { body: 'Note' })
  const { text } = write(source, [drawn(mark)])

  expect(body(text('EPUB/one.xhtml'))).toMatch(
    /^<p><a href="two.xhtml"><span[^>]*>alpha<\/span> <i>beta<\/i><\/a><sup .*<\/sup> end<\/p>$/,
  )
})

test('a sticky note on a chapter that is only a picture is linked below it', () => {
  const source = book({ 'one.xhtml': xhtml('<img src="picture.jpg" alt=""/>') })
  const { text, unplaced } = write(source, [drawn(epubNote('epubcfi(/6/2!/4/2)', 'Cover'))])

  expect(unplaced).toBe(0)
  expect(body(text('EPUB/one.xhtml'))).toMatch(/^<img [^>]*\/><p><sup .*<\/sup><\/p>$/)
})

test('highlights without comments add no Notes chapter', () => {
  const source = book({ 'one.xhtml': xhtml('<p>alpha beta</p>') })
  const { entries } = write(source, [drawn(epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:5)', 'alpha'))])

  expect(Object.keys(entries)).not.toContain('EPUB/dogear-notes.xhtml')
  expect(entries['EPUB/content.opf']).toEqual(unzipSync(source)['EPUB/content.opf'])
})

// Marks that cannot be placed

test('a mark that cannot be placed is listed in Notes and never drawn elsewhere', () => {
  const broken = '<html><body><p>alpha<br></p></body></html>'

  const source = book({
    'one.xhtml': xhtml('<p>alpha beta</p>'),
    'broken.xhtml': broken,
    'three.xhtml': xhtml('<p>omega</p>'),
  })

  const marks = [
    epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:5)', 'other words'),
    epubHighlight('epubcfi(/6/2!/4/20,/1:0,/1:5)', 'missing node', { body: 'Lost' }),
    epubHighlight('epubcfi(/6/4!/4/2,/1:0,/1:5)', 'alpha'),
    epubHighlight('epubcfi(/6/40!/4/2,/1:0,/1:5)', 'missing chapter'),
    epubHighlight('nonsense', 'not a position'),
    epubHighlight('epubcfi(/6/6!/4/2,/1:0,/1:5)', 'omega', { body: 'Found' }),
  ]

  const { text, unplaced } = write(source, marks.map(drawn))
  const notes = text('EPUB/dogear-notes.xhtml')

  expect(unplaced).toBe(5)
  expect(body(text('EPUB/one.xhtml'))).toBe('<p>alpha beta</p>')
  expect(text('EPUB/broken.xhtml')).toBe(broken)
  expect(body(text('EPUB/three.xhtml'))).toContain('[4]')

  expect(notes).toContain('<p>[1] “other words”</p>')
  expect(notes).toContain('<p>[2] “missing node”</p><p>Lost</p>')
  expect(notes).toContain('<p>[3] “alpha”</p>')
  expect(notes).toContain('[4]</a> “omega”</p><p>Found</p>')
  expect(notes).toContain('<p>[5] “missing chapter”</p>')
  expect(notes).toContain('<p>[6] “not a position”</p>')
})

// Package

test('a damaged EPUB says so when there is something to write into it', () => {
  const input = {
    bytes: strToU8('not a ZIP file'),
    marks: [],
    details: { title: 'garden', author: null },
    fallbackTitle: 'garden',
  }

  expect(exportEpub(input)).toEqual({ bytes: null, unplaced: 0 })

  expect(() =>
    exportEpub({ ...input, marks: [drawn(epubNote('epubcfi(/6/2!/4/2/1:0)', 'Note'))] }),
  ).toThrow('This EPUB is damaged, so Dogear cannot write your changes into it.')
})

test('links are relative and encoded between nested folders, in EPUB 2 without EPUB 3 markup', () => {
  const source = book(
    { 'text/part%20%C3%A1%231/one.xhtml': xhtml('<p>alpha beta</p>') },
    { version: '2.0', opf: 'OPS/book/content.opf' },
  )

  const mark = epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:5)', 'alpha', { body: 'Note' })
  const { text, unplaced } = write(source, [drawn(mark)])
  const chapter = text('OPS/book/text/part á#1/one.xhtml')
  const notes = text('OPS/book/dogear-notes.xhtml')

  expect(unplaced).toBe(0)
  expect(chapter).toContain(`href="../../dogear-notes.xhtml#dogear-note-${mark.id}"`)
  expect(notes).toContain(`href="text/part%20%C3%A1%231/one.xhtml#dogear-ref-${mark.id}"`)
  expect(chapter + notes).not.toContain('epub:type')
})

test('a file name written as UTF-8 without the flag keeps its letters', () => {
  const source = Buffer.from(book({ 'cap%C3%ADtulo.xhtml': xhtml('<p>alpha beta</p>') }))

  // Clear the UTF-8 flag (bit 11) of every local and central header
  for (const [signature, flags] of [
    ['PK\u0003\u0004', 6],
    ['PK\u0001\u0002', 8],
  ] as const)
    for (let at = source.indexOf(signature); at >= 0; at = source.indexOf(signature, at + 4))
      source[at + flags + 1] &= ~0x08

  const { text, unplaced } = write(source, [
    drawn(epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:5)', 'alpha')),
  ])

  expect(unplaced).toBe(0)
  expect(body(text('EPUB/capítulo.xhtml'))).toContain('<span')
})

test('entries that do not change keep their bytes, and mimetype stays first and stored', () => {
  const source = book({
    'one.xhtml': xhtml('<p>alpha beta</p>'),
    'two.xhtml': xhtml('<p  class = "odd">gamma</p>'),
  })

  const { bytes, entries } = write(source, [
    drawn(epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:5)', 'alpha', { body: 'Note' })),
  ])

  const before = unzipSync(source)

  for (const name of Object.keys(before))
    if (!['EPUB/one.xhtml', 'EPUB/content.opf'].includes(name))
      expect(entries[name], name).toEqual(before[name])

  expect(Buffer.from(bytes.slice(30, 58)).toString()).toBe('mimetypeapplication/epub+zip')
})

test('a name already marked as UTF-8 is kept, even when it looks garbled', () => {
  const source = book({ 'Ã©.xhtml': xhtml('<p>alpha</p>'), 'é.xhtml': xhtml('<p>beta</p>') })
  const { entries } = write(source, [], { ...held, title: 'New' })

  expect(Object.keys(entries).sort()).toEqual(Object.keys(unzipSync(source)).sort())
})

test('a book with a damaged chapter is still copied when nothing changes', () => {
  const source = Buffer.from(book({ 'one.xhtml': xhtml('<p>alpha beta</p>') }))
  const name = 'EPUB/one.xhtml'

  // Overwrite the start of the compressed chapter, which follows its name
  source.fill(0xff, source.indexOf(name) + name.length, source.indexOf(name) + name.length + 8)

  const input = { bytes: source, marks: [], fallbackTitle: 'garden' }

  expect(exportEpub({ ...input, details: held }).bytes).toBeNull()
  expect(() => exportEpub({ ...input, details: { ...held, title: 'New' } })).toThrow('damaged')
})

test('an exported book exports again, beside its earlier Notes chapter', () => {
  const source = book({ 'one.xhtml': xhtml('<p>alpha beta</p>') })

  const first = write(source, [
    drawn(epubHighlight('epubcfi(/6/2!/4/2,/1:0,/1:5)', 'alpha', { body: 'First' })),
  ])

  // In the exported chapter the rest of the paragraph follows the span and the link.
  const second = write(first.bytes, [
    drawn(epubHighlight('epubcfi(/6/2!/4/2,/5:1,/5:5)', 'beta', { body: 'Second' })),
  ])

  expect(second.unplaced).toBe(0)
  expect(second.text('EPUB/dogear-notes.xhtml')).toBe(first.text('EPUB/dogear-notes.xhtml'))
  expect(second.text('EPUB/dogear-notes-2.xhtml')).toContain('Second')
  expect(second.text('EPUB/content.opf')).toContain('<itemref idref="dogear-notes-2"/></spine>')
})

// Details

const metadata = `<dc:title id="t" opf:file-as="garden, The">The garden</dc:title><meta refines="#t" property="file-as">garden, The</meta><meta refines="#t" property="title-type">main</meta><dc:creator id="a">Ana</dc:creator><meta refines="#a" property="role">aut</meta><dc:creator id="b">Luis</dc:creator><meta refines="#b" property="role">aut</meta><dc:language>es</dc:language>`

test('details equal to what an import reads are left alone', () => {
  const bytes = book({ 'one.xhtml': xhtml('<p>alpha</p>') }, { metadata })

  expect(exportEpub({ bytes, marks: [], details: held, fallbackTitle: 'garden' })).toEqual({
    bytes: null,
    unplaced: 0,
  })
})

test('a new title and author replace every old one, with the data that described them', () => {
  const bytes = book({ 'one.xhtml': xhtml('<p>alpha</p>') }, { metadata })
  const { text } = write(bytes, [], { title: 'Jardín & <sol>', author: 'Eva' })

  expect(text('EPUB/content.opf')).toContain(
    '<dc:title id="t">Jardín &amp; &lt;sol&gt;</dc:title><meta refines="#t" property="title-type">main</meta><dc:creator id="a">Eva</dc:creator><meta refines="#a" property="role">aut</meta><dc:language>es</dc:language></metadata>',
  )
})

test('a cleared author removes every creator', () => {
  const bytes = book({ 'one.xhtml': xhtml('<p>alpha</p>') }, { metadata })
  const { text } = write(bytes, [], { title: held.title, author: null })

  expect(text('EPUB/content.opf')).not.toContain('dc:creator')
  expect(text('EPUB/content.opf')).toContain('opf:file-as="garden, The">The garden</dc:title>')
})

test('a book without an author gets one', () => {
  const bytes = book(
    { 'one.xhtml': xhtml('<p>alpha</p>') },
    { metadata: '<dc:title>The garden</dc:title>' },
  )

  const { text } = write(bytes, [], { title: held.title, author: 'Eva' })

  expect(text('EPUB/content.opf')).toContain(
    '<dc:title>The garden</dc:title><dc:creator>Eva</dc:creator></metadata>',
  )
})

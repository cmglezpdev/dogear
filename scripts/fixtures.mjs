import { PDFDocument, StandardFonts } from 'pdf-lib'
import { zipSync, strToU8 } from 'fflate'
import { mkdir, writeFile } from 'node:fs/promises'

const directory = new URL('../tests/fixtures/', import.meta.url)

await mkdir(directory, { recursive: true })

// PDF fixture
const pdf = await PDFDocument.create()

pdf.setTitle('Un paseo entre páginas')
pdf.setAuthor('Dogear')
const font = await pdf.embedFont(StandardFonts.TimesRoman)

for (let i = 1; i <= 8; i++) {
  const page = pdf.addPage([480, 640])

  page.drawText(`Un paseo entre paginas`, { x: 48, y: 560, size: 23, font })
  page.drawText(`Pagina ${i}: El jardin de las palabras`, { x: 48, y: 510, size: 15, font })

  for (let line = 0; line < 13; line++)
    page.drawText('Leer es detenerse y mirar el mundo con otros ojos.', {
      x: 48,
      y: 465 - line * 24,
      size: 12,
      font,
    })

  page.drawText(String(i), { x: 235, y: 35, size: 12, font })
}

await writeFile(new URL('walk.pdf', directory), await pdf.save())

// EPUB fixture
const chapters = ['El umbral', 'El jardín', 'La vuelta']

const files = {
  mimetype: strToU8('application/epub+zip'),
  'META-INF/container.xml': strToU8(
    '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="EPUB/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  ),
  'EPUB/content.opf': strToU8(
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:dogear:fixture</dc:identifier><dc:title>El jardín de las palabras</dc:title><dc:creator>Dogear</dc:creator><dc:language>es</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="css" href="book.css" media-type="text/css"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chapters.map((_, i) => `<item id="c${i}" href="chapter${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`,
  ),
  // Real books ship their own stylesheet, which the reader must be allowed to load.
  'EPUB/book.css': strToU8('h1 { letter-spacing: 0.02em; }'),
  'EPUB/nav.xhtml': strToU8(
    `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contenido</title></head><body><nav epub:type="toc"><h1>Contenido</h1><ol>${chapters.map((name, i) => `<li><a href="chapter${i}.xhtml">${name}</a></li>`).join('')}</ol></nav></body></html>`,
  ),
}

for (const [i, name] of chapters.entries())
  files[`EPUB/chapter${i}.xhtml`] = strToU8(
    `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${name}</title><link rel="stylesheet" type="text/css" href="book.css"/></head><body><h1>${name}</h1>${Array.from({ length: 12 }, (_, j) => `<p>Capítulo ${i + 1}, párrafo ${j + 1}. En el jardín de las palabras cada libro abre una puerta. La tarde invita a leer con calma y a escuchar el sonido de las hojas. Este texto es una creación original para probar Dogear.</p>`).join('')}</body></html>`,
  )

await writeFile(new URL('garden.epub', directory), zipSync(files, { level: 0 }))
console.log('Generated original PDF and EPUB fixtures, CC0.')

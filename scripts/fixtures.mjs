import { PDFDocument, StandardFonts } from 'pdf-lib'
import { zipSync, strToU8, strFromU8, zlibSync } from 'fflate'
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

// Original raster cover: a book and sun on a green field, built directly as PNG pixels.
function pngChunk(type, bytes) {
  const name = Buffer.from(type)
  const data = Buffer.concat([name, bytes])
  let crc = 0xffffffff

  for (const byte of data) {
    crc ^= byte

    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }

  const chunk = Buffer.alloc(bytes.length + 12)

  chunk.writeUInt32BE(bytes.length, 0)
  data.copy(chunk, 4)
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4)

  return chunk
}

const width = 320
const height = 480
const pixels = Buffer.alloc(height * (1 + width * 3))

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const sun = (x - 226) ** 2 + (y - 118) ** 2 < 43 ** 2
    const book = x > 56 && x < 264 && y > 252 && y < 356
    const spine = Math.abs(x - 160) < 3 && book
    const line = book && y % 18 < 2 && x > 72 && x < 248

    const color = sun
      ? [237, 192, 90]
      : spine || line
        ? [85, 102, 79]
        : book
          ? [246, 237, 207]
          : [45, 91, 76]

    const offset = y * (1 + width * 3) + 1 + x * 3

    pixels.set(color, offset)
  }
}

const header = Buffer.alloc(13)

header.writeUInt32BE(width, 0)
header.writeUInt32BE(height, 4)
header[8] = 8
header[9] = 2
const cover = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', header),
  pngChunk('IDAT', zlibSync(pixels)),
  pngChunk('IEND', Buffer.alloc(0)),
])

const coverPackage = strFromU8(files['EPUB/content.opf'])
  .replace('urn:dogear:fixture', 'urn:dogear:cover-fixture')
  .replace('El jardín de las palabras', 'Un libro bajo el sol')
  .replace(
    '<manifest>',
    '<manifest><item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/>',
  )

await writeFile(
  new URL('cover.epub', directory),
  zipSync(
    {
      ...files,
      'EPUB/content.opf': strToU8(coverPackage),
      'EPUB/cover.png': cover,
    },
    { level: 0 },
  ),
)

console.log('Generated original PDF and EPUB fixtures, CC0.')

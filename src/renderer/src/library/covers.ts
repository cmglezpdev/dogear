import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { makeBook } from 'foliate-js/view.js'
import { bookUrl, type Book, type BookId } from '@shared/contracts'
import { openPdf } from '@/readers/pdf'

function coverCanvas(width: number, height: number): HTMLCanvasElement {
  const scale = Math.min(480 / width, 720 / height, 1)
  const canvas = document.createElement('canvas')

  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))

  return canvas
}

function jpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => resolve(blob && blob.size <= 2 * 1024 * 1024 ? blob : null),
      'image/jpeg',
      0.85,
    )
  })
}

// An SVG drawn as an image cannot load other files, so one that points at them would draw blank.
function svgLinksFiles(svg: string): boolean {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')

  return [...parsed.querySelectorAll('*')].some((element) =>
    [...element.attributes].some(
      (attribute) => attribute.localName === 'href' && !/^(#|data:)/.test(attribute.value.trim()),
    ),
  )
}

// Loading reads the image size without decoding its pixels. An image that cannot load is no cover.
async function loadImage(url: string): Promise<HTMLImageElement | null> {
  const image = new Image()

  image.src = url

  const loaded = await new Promise<boolean>((resolve) => {
    image.onload = () => resolve(true)
    image.onerror = () => resolve(false)
  })

  return loaded && image.naturalWidth && image.naturalHeight ? image : null
}

async function epubCover(book: Book): Promise<Blob | null> {
  const epub = await makeBook(bookUrl(book.id))

  try {
    const blob = await epub.getCover()
    const svg = blob?.type === 'image/svg+xml'

    if (!blob || (svg && svgLinksFiles(await blob.text()))) return null

    const url = URL.createObjectURL(blob)

    try {
      const image = await loadImage(url)

      if (!image) return null

      const canvas = coverCanvas(image.naturalWidth, image.naturalHeight)
      const context = canvas.getContext('2d')

      if (!context) throw new Error('No 2D canvas context for the cover.')

      context.fillStyle = 'white'
      context.fillRect(0, 0, canvas.width, canvas.height)

      if (svg) context.drawImage(image, 0, 0, canvas.width, canvas.height)
      else {
        // Decode at the cover size, so a huge image never sits in memory at full size.
        const bitmap = await createImageBitmap(blob, {
          resizeWidth: canvas.width,
          resizeHeight: canvas.height,
          resizeQuality: 'high',
        })

        context.drawImage(bitmap, 0, 0)
        bitmap.close()
      }

      return await jpeg(canvas)
    } finally {
      URL.revokeObjectURL(url)
    }
  } finally {
    epub.destroy?.()
  }
}

// Null means the book has no usable cover and is saved as none. Any other failure throws and
// leaves the book pending, so the next launch tries again.
export async function renderCover(book: Book): Promise<Blob | null> {
  if (book.format === 'epub') return epubCover(book)

  const task = openPdf(book.id)

  try {
    const pdf = await task.promise
    const page = await pdf.getPage(1)
    const viewport = page.getViewport({ scale: 1 })
    const canvas = coverCanvas(viewport.width, viewport.height)

    await page.render({
      canvas,
      viewport: page.getViewport({ scale: canvas.width / viewport.width }),
    }).promise

    return await jpeg(canvas)
  } finally {
    await task.destroy()
  }
}

export function useCovers(books: Book[], setBooks: Dispatch<SetStateAction<Book[]>>): void {
  const queued = useRef(new Set<BookId>())
  const queue = useRef(Promise.resolve())

  useEffect(() => {
    for (const book of books) {
      if (book.cover !== 'pending' || queued.current.has(book.id)) continue

      queued.current.add(book.id)

      queue.current = queue.current.then(async () => {
        try {
          const blob = await renderCover(book)
          const image = blob ? new Uint8Array(await blob.arrayBuffer()) : null
          const saved = await window.dogear.saveCover({ id: book.id, image })

          setBooks((current) =>
            current.map((item) => (item.id === saved.id ? { ...item, cover: saved.cover } : item)),
          )
        } catch {
          // A failed render or save keeps the book pending and the placeholder, and the next launch retries.
        }
      })
    }
  }, [books, setBooks])
}

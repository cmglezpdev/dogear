import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { makeBook } from 'foliate-js/view.js'
import { bookUrl, type Book, type BookId } from '@shared/contracts'

GlobalWorkerOptions.workerSrc = workerUrl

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

async function epubCover(book: Book): Promise<Blob | null> {
  const epub = await makeBook(bookUrl(book.id))

  try {
    const blob = await epub.getCover()

    if (!blob) return null

    const url = blob.type === 'image/svg+xml' ? URL.createObjectURL(blob) : null
    const image = url ? new Image() : await createImageBitmap(blob)

    try {
      if (image instanceof HTMLImageElement && url) {
        image.src = url
        await image.decode()
      }

      const canvas = coverCanvas(image.width, image.height)
      const context = canvas.getContext('2d')

      if (!context) return null

      context.fillStyle = 'white'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)

      return await jpeg(canvas)
    } finally {
      if (url) URL.revokeObjectURL(url)
      if (image instanceof ImageBitmap) image.close()
    }
  } finally {
    epub.destroy?.()
  }
}

export async function renderCover(book: Book): Promise<Blob | null> {
  try {
    if (book.format === 'epub') return await epubCover(book)

    const task = getDocument({ url: bookUrl(book.id) })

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
  } catch {
    return null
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
          // A failed cover save keeps the placeholder and can retry at the next launch.
        }
      })
    }
  }, [books, setBooks])
}

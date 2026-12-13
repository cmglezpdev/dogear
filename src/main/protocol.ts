import { open } from 'node:fs/promises'
import { BookIdSchema } from '@shared/contracts'
import type { Library } from './library'

// HTTP Range parsing

export function parseRange(
  header: string | null,
  size: number,
): { start: number; end: number } | null {
  if (!header) return { start: 0, end: size - 1 }

  const match = /^bytes=(\d*)-(\d*)$/.exec(header)

  if (!match || (!match[1] && !match[2])) return null

  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] ? (match[2] ? Math.min(Number(match[2]), size - 1) : size - 1) : size - 1

  return Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start >= 0 &&
    start <= end &&
    start < size
    ? { start, end }
    : null
}

// Serve library files over dogear://book/<id> and dogear://cover/<id>

export async function serveBook(request: Request, library: Library): Promise<Response> {
  const url = new URL(request.url)
  const id = BookIdSchema.safeParse(url.pathname.slice(1))

  if (
    !['book', 'cover'].includes(url.host) ||
    !id.success ||
    !['GET', 'HEAD'].includes(request.method)
  )
    return new Response(null, { status: 404 })

  try {
    const book = library.db.require(id.data)
    const isCover = url.host === 'cover'

    if (isCover && book.cover !== 'ready') return new Response(null, { status: 404 })

    const path = isCover ? library.coverPath(id.data) : library.path(id.data)

    // Saving details replaces the file. An open file keeps its own length and bytes.
    const file = await open(path, 'r')
    const { size } = await file.stat()
    const rangeHeader = request.headers.get('Range')
    const range = parseRange(rangeHeader, size)

    const handle = range && request.method !== 'HEAD' ? file : null

    if (!handle) await file.close()

    if (!range)
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })

    const headers: Record<string, string> = {
      'Content-Type': isCover
        ? 'image/jpeg'
        : book.format === 'pdf'
          ? 'application/pdf'
          : 'application/epub+zip',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(range.end - range.start + 1),
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    }

    if (rangeHeader) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`

    let position = range.start
    let closed = false

    const close = async (): Promise<void> => {
      if (!closed && handle) {
        closed = true
        await handle.close()
      }
    }

    // Stream the requested bytes in chunks
    const body = handle
      ? new ReadableStream<Uint8Array>({
          async pull(controller) {
            try {
              const buffer = new Uint8Array(Math.min(65536, range.end - position + 1))
              const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)

              if (bytesRead) {
                controller.enqueue(buffer.subarray(0, bytesRead))
                position += bytesRead
              }

              if (!bytesRead || position > range.end) {
                await close()
                controller.close()
              }
            } catch (error) {
              await close()
              controller.error(error)
            }
          },
          async cancel() {
            await close()
          },
        })
      : null

    return new Response(body, { status: rangeHeader ? 206 : 200, headers })
  } catch {
    return new Response(null, { status: 404 })
  }
}

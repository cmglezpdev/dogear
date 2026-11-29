import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { bookUrl, type BookId } from '@shared/contracts'

GlobalWorkerOptions.workerSrc = workerUrl

// The reader and the cover renderer open a PDF with the same bundled CMaps, fonts and decoders.
export function openPdf(id: BookId): PDFDocumentLoadingTask {
  return getDocument({
    url: bookUrl(id),
    cMapUrl: new URL('pdfjs/cmaps/', window.location.href).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('pdfjs/standard_fonts/', window.location.href).href,
    wasmUrl: new URL('pdfjs/wasm/', window.location.href).href,
  })
}

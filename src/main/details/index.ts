import type { Book, BookDetails } from '@shared/contracts'
import { readEpub, writeEpub } from './epub'
import { foundDetails, type FoundDetails } from './found'
import { readPdf, writePdf } from './pdf'

export interface FileDetails {
  details: FoundDetails
  totalPages: number | null
}

// Never fails: a protected PDF or an unusual EPUB has no details here, but still opens in the reader.
export async function readDetails(bytes: Uint8Array, format: Book['format']): Promise<FileDetails> {
  try {
    return format === 'pdf' ? await readPdf(bytes) : { details: readEpub(bytes), totalPages: null }
  } catch {
    return { details: foundDetails({}), totalPages: null }
  }
}

// Returns the same array when the file already holds these details, and null when it is locked.
// A file that cannot take them throws.
export async function writeDetails(
  bytes: Uint8Array,
  format: Book['format'],
  details: BookDetails,
  now: Date,
): Promise<Uint8Array | null> {
  // No format has a place for a number without a series.
  const writable = details.series ? details : { ...details, series_number: null }

  return format === 'pdf' ? writePdf(bytes, writable, now) : writeEpub(bytes, writable)
}

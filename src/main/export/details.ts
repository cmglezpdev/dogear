import type { ExportMark } from '@shared/exportMarks'

export interface Details {
  title: string
  author: string | null
}

export interface ExportInput {
  bytes: Uint8Array
  marks: ExportMark[]
  // What the file should say, or null to leave its title and author alone.
  details: Details | null
  // The title an import gives a file that names none, so an unedited one is never written back.
  fallbackTitle: string
}

export interface ExportOutput {
  // Null when the file already holds everything asked for.
  bytes: Uint8Array | null
  unplaced: number
}

// The details to write: only those that differ from what an import reads in the file.
export function changedDetails(
  wanted: Details | null,
  held: { title: string | null; author: string | null },
  fallbackTitle: string,
): Partial<Details> {
  const changed: Partial<Details> = {}

  if (wanted && wanted.title !== (held.title ?? fallbackTitle)) changed.title = wanted.title
  if (wanted && wanted.author !== held.author) changed.author = wanted.author

  return changed
}

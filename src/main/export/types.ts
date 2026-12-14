import type { ExportMark } from '@shared/exportMarks'

export interface ExportInput {
  // The stored copy, which already holds the details that the reader edited.
  bytes: Uint8Array
  marks: ExportMark[]
}

export interface ExportOutput {
  // Null when there are no marks to write, so the export is the stored copy.
  bytes: Uint8Array | null
  unplaced: number
}

import { z } from 'zod'
export const BookIdSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .brand<'BookId'>()
export type BookId = z.infer<typeof BookIdSchema>
export const LocatorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pdf'), page: z.number().int().min(1) }),
  z.object({ kind: z.literal('epub'), cfi: z.string().min(1).max(8192) }),
])
export type Locator = z.infer<typeof LocatorSchema>
export const BookSchema = z.object({
  id: BookIdSchema,
  format: z.enum(['pdf', 'epub']),
  title: z.string(),
  author: z.string().nullable(),
  file_name: z.string(),
  added_at: z.string(),
  last_opened_at: z.string().nullable(),
  locator: LocatorSchema.nullable(),
  progress: z.number().min(0).max(1),
  total_pages: z.number().int().positive().nullable(),
})
export type Book = z.infer<typeof BookSchema>
export const ProgressSchema = z.object({
  id: BookIdSchema,
  locator: LocatorSchema,
  progress: z.number().min(0).max(1),
  totalPages: z.number().int().positive().optional(),
})
export type ReadingProgress = z.infer<typeof ProgressSchema>
export interface DogearAPI {
  listBooks(): Promise<Book[]>
  importBooks(): Promise<Book[]>
  importDrop(files: File[]): Promise<Book[]>
  openBook(id: BookId): Promise<Book>
  saveProgress(progress: ReadingProgress): Promise<void>
}
export const bookUrl = (id: BookId): string => `dogear://book/${id}`

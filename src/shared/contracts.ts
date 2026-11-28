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
  note_count: z.number().int().nonnegative().default(0),
})
export type Book = z.infer<typeof BookSchema>
export const ProgressSchema = z.object({
  id: BookIdSchema,
  locator: LocatorSchema,
  progress: z.number().min(0).max(1),
  totalPages: z.number().int().positive().optional(),
})
export type ReadingProgress = z.infer<typeof ProgressSchema>
export const AnnotationColorSchema = z.enum(['yellow', 'red', 'green', 'blue'])
export type AnnotationColor = z.infer<typeof AnnotationColorSchema>
export const ColorLabelsSchema = z.object({
  yellow: z.string().trim().min(1).max(60),
  red: z.string().trim().min(1).max(60),
  green: z.string().trim().min(1).max(60),
  blue: z.string().trim().min(1).max(60),
}).strict()
export type ColorLabels = z.infer<typeof ColorLabelsSchema>
export const defaultColorLabels: ColorLabels = {
  yellow: 'Idea clave', red: 'Importante', green: 'Ejemplo o dato', blue: 'Para revisar',
}
export const PointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict()
export const RectSchema = PointSchema.extend({
  width: z.number().positive().max(1), height: z.number().positive().max(1),
}).refine(rect => rect.x + rect.width <= 1.000001 && rect.y + rect.height <= 1.000001)
export const StrokeSchema = z.object({
  points: z.array(PointSchema).min(2).max(20000),
  width: z.number().positive().max(0.1),
}).strict()
const quote = z.string().trim().min(1).max(100000)
const PdfMarkSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('highlight'), quote, rects: z.array(RectSchema).min(1).max(10000) }).strict(),
  z.object({ type: z.literal('note'), point: PointSchema.optional() }).strict(),
  z.object({ type: z.literal('ink'), strokes: z.array(StrokeSchema).min(1).max(10000) }).strict(),
])
const EpubMarkSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('highlight'), quote }).strict(),
  z.object({ type: z.literal('note') }).strict(),
])
const annotationFields = {
  book_id: BookIdSchema,
  color: AnnotationColorSchema,
  body: z.string().max(100000),
}
const PdfAnnotationDraftSchema = z.object({
  ...annotationFields, locator: LocatorSchema.options[0], mark: PdfMarkSchema,
}).strict()
const EpubAnnotationDraftSchema = z.object({
  ...annotationFields, locator: LocatorSchema.options[1], mark: EpubMarkSchema,
}).strict()
export const AnnotationDraftSchema = z.union([PdfAnnotationDraftSchema, EpubAnnotationDraftSchema])
export type AnnotationDraft = z.infer<typeof AnnotationDraftSchema>
const annotationMetadata = {
  id: z.uuid(), created_at: z.iso.datetime(), updated_at: z.iso.datetime(),
}
export const AnnotationSchema = z.union([
  PdfAnnotationDraftSchema.extend(annotationMetadata), EpubAnnotationDraftSchema.extend(annotationMetadata),
])
export type Annotation = z.infer<typeof AnnotationSchema>
export type PdfAnnotation = Extract<Annotation, { locator: { kind: 'pdf' } }>
export type Point = z.infer<typeof PointSchema>
export type Stroke = z.infer<typeof StrokeSchema>
export const AnnotationKeySchema = z.object({ book_id: BookIdSchema, id: z.uuid() }).strict()
export interface DogearAPI {
  listAnnotations(bookId: BookId): Promise<Annotation[]>
  createAnnotation(input: AnnotationDraft): Promise<Annotation>
  updateAnnotation(input: Annotation): Promise<Annotation>
  deleteAnnotation(input: z.infer<typeof AnnotationKeySchema>): Promise<void>
  getColorLabels(): Promise<ColorLabels>
  saveColorLabels(labels: ColorLabels): Promise<ColorLabels>
  listBooks(): Promise<Book[]>
  importBooks(): Promise<Book[]>
  importDrop(files: File[]): Promise<Book[]>
  openBook(id: BookId): Promise<Book>
  saveProgress(progress: ReadingProgress): Promise<void>
}
export const bookUrl = (id: BookId): string => `dogear://book/${id}`

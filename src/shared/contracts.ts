import { z } from 'zod'

// Books and locators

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

export const CoverStateSchema = z.enum(['pending', 'ready', 'none'])

export const CoverSchema = z.object({
  id: BookIdSchema,
  image: z
    .instanceof(Uint8Array)
    .refine((image) => image.byteLength <= 2 * 1024 * 1024)
    .refine((image) => image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff)
    .nullable(),
})

const optionalText = (max: number, valid: (text: string) => boolean = () => true, hint = '') =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .refine((text) => !text || valid(text), hint)
    .transform((text) => text || null)
    .nullable()

function isPartialDate(text: string): boolean {
  if (!/^\d{4}(-\d{2}){0,2}$/.test(text)) return false

  // Date.parse rejects a month 13, but rolls a 30 February over to March.
  const date = new Date(text)

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
}

function isLanguageTag(text: string): boolean {
  try {
    return Intl.getCanonicalLocales(text).length === 1
  } catch {
    return false
  }
}

export const BookDetailsSchema = z
  .object({
    title: z.string().trim().min(1, 'Enter a title.').max(500, 'Use 500 characters or fewer.'),
    // Several authors are joined with ", ".
    author: optionalText(500),
    // Plain text, never HTML.
    description: optionalText(10000),
    // The publisher of a book, or the site a web page or a newsletter came from.
    publisher: optionalText(500),
    published: optionalText(10, isPartialDate, 'Use a year, YYYY-MM or YYYY-MM-DD.'),
    language: optionalText(100, isLanguageTag, 'Use a language code, such as en or pt-BR.'),
    source_url: optionalText(
      2000,
      (text) => z.url({ protocol: /^https?$/ }).safeParse(text).success,
      'Use a link that starts with http:// or https://.',
    ),
    series: optionalText(500),
    series_number: z.number('Use a number.').min(0, 'Use zero or more.').nullable(),
    isbn: optionalText(
      30,
      (text) => /^(\d{9}[\dXx]|\d{13})$/.test(text.replace(/[-\s]/g, '')),
      'An ISBN has 10 or 13 digits.',
    ),
  })
  .strict()

export type BookDetails = z.infer<typeof BookDetailsSchema>

export const BookSchema = z.object({
  ...BookDetailsSchema.shape,
  id: BookIdSchema,
  cover: CoverStateSchema,
  format: z.enum(['pdf', 'epub']),
  file_name: z.string(),
  added_at: z.string(),
  last_opened_at: z.string().nullable(),
  locator: LocatorSchema.nullable(),
  progress: z.number().min(0).max(1),
  total_pages: z.number().int().positive().nullable(),
  note_count: z.number().int().nonnegative().default(0),
  seconds_read: z.number().int().nonnegative().default(0),
})

export type Book = z.infer<typeof BookSchema>

const BookDetailsOnly = z.object(BookDetailsSchema.shape)

export const detailsOf = (book: Book): BookDetails => BookDetailsOnly.parse(book)

export const SaveDetailsSchema = z.object({ id: BookIdSchema, details: BookDetailsSchema }).strict()

// The database always has the details. `file` says what happened to Dogear's copy of the book:
// `locked` is a PDF that is encrypted or certified, and `failed` is any other file that was left as
// it was.
export interface SavedDetails {
  book: Book
  file: 'written' | 'locked' | 'failed'
}

export const ProgressSchema = z.object({
  id: BookIdSchema,
  locator: LocatorSchema,
  progress: z.number().min(0).max(1),
  totalPages: z.number().int().positive().optional(),
})

export type ReadingProgress = z.infer<typeof ProgressSchema>

// Annotations

export const AnnotationColorSchema = z.enum(['yellow', 'red', 'green', 'blue'])
export type AnnotationColor = z.infer<typeof AnnotationColorSchema>

// Geometry (PDF values are normalised to 0..1)

export const PointSchema = z
  .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
  .strict()

export const RectSchema = PointSchema.extend({
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
}).refine((rect) => rect.x + rect.width <= 1.000001 && rect.y + rect.height <= 1.000001)

export const StrokeSchema = z
  .object({
    points: z.array(PointSchema).min(2).max(20000),
    width: z.number().positive().max(0.1),
  })
  .strict()

// Marks per format

const quote = z.string().trim().min(1).max(100000)

const PdfMarkSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('highlight'), quote, rects: z.array(RectSchema).min(1).max(10000) })
    .strict(),
  z.object({ type: z.literal('note'), point: PointSchema.optional() }).strict(),
  z.object({ type: z.literal('ink'), strokes: z.array(StrokeSchema).min(1).max(10000) }).strict(),
])

const EpubMarkSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('highlight'), quote }).strict(),
  z.object({ type: z.literal('note') }).strict(),
])

// Drafts and stored annotations

// Longest stored comment, in characters of Markdown. The editors refuse to save a longer one.
export const maxAnnotationBody = 100000

const annotationFields = {
  book_id: BookIdSchema,
  color: AnnotationColorSchema,
  // Annotation comments are stored as Markdown.
  body: z.string().max(maxAnnotationBody),
}

const PdfAnnotationDraftSchema = z
  .object({
    ...annotationFields,
    locator: LocatorSchema.options[0],
    mark: PdfMarkSchema,
  })
  .strict()

const EpubAnnotationDraftSchema = z
  .object({
    ...annotationFields,
    locator: LocatorSchema.options[1],
    mark: EpubMarkSchema,
  })
  .strict()

export const AnnotationDraftSchema = z.union([PdfAnnotationDraftSchema, EpubAnnotationDraftSchema])
export type AnnotationDraft = z.infer<typeof AnnotationDraftSchema>

const annotationMetadata = {
  id: z.uuid(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
}

export const AnnotationSchema = z.union([
  PdfAnnotationDraftSchema.extend(annotationMetadata),
  EpubAnnotationDraftSchema.extend(annotationMetadata),
])

export type Annotation = z.infer<typeof AnnotationSchema>
export type PdfAnnotation = Extract<Annotation, { locator: { kind: 'pdf' } }>
export type Point = z.infer<typeof PointSchema>
export type Stroke = z.infer<typeof StrokeSchema>

export const AnnotationKeySchema = z.object({ book_id: BookIdSchema, id: z.uuid() }).strict()

// Reading facts. Main stores only these two tables and derives every statistic from them.
// A local calendar day, `YYYY-MM-DD`. Main computes it from its clock; the renderer never sends one.
export const DaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .brand<'Day'>()

export type Day = z.infer<typeof DaySchema>

// One row of page_visits: this page was current for long enough to count as read.
// A PDF page is the real 1-based page. An EPUB has no fixed pages, so it is Foliate's
// 1-based location number, which is approximate.
export const PageVisitSchema = z
  .object({ book_id: BookIdSchema, page: z.number().int().min(1).max(1_000_000) })
  .strict()

export type PageVisit = z.infer<typeof PageVisitSchema>

export const maxSessionSeconds = 24 * 60 * 60

// How long ago a session may have started when it is saved. A paused timer can wait for days.
export const maxSessionAgeMs = 366 * 24 * 60 * 60 * 1000

export const SessionIdSchema = z.uuid()

const sessionFields = {
  id: SessionIdSchema,
  book_id: BookIdSchema,
  // Active reading time. Pauses are excluded.
  seconds: z.number().int().min(1).max(maxSessionSeconds),
  // Clock time since the timer started, pauses included. Main subtracts it from its own clock to
  // place the start, so the renderer never sends a date and the two clocks need not agree.
  started_ms_ago: z.number().int().min(0).max(maxSessionAgeMs),
}

// A session cannot hold more active time than the clock time since it started.
const startedBeforeItsTime = (session: { seconds: number; started_ms_ago: number }): boolean =>
  session.seconds * 1000 <= session.started_ms_ago

const startedMessage = 'Reading time exceeds the time since the session started.'

// A target belongs to a countdown only, so the other combinations cannot be built.
export const ReadingSessionSchema = z.discriminatedUnion('mode', [
  z
    .object({ ...sessionFields, mode: z.literal('stopwatch') })
    .strict()
    .refine(startedBeforeItsTime, startedMessage),
  z
    .object({
      ...sessionFields,
      mode: z.literal('countdown'),
      target_seconds: z.number().int().min(1).max(maxSessionSeconds),
    })
    .strict()
    .refine(startedBeforeItsTime, startedMessage)
    .refine(
      (session) => session.seconds <= session.target_seconds,
      'Reading time exceeds the countdown duration.',
    ),
])

export type ReadingSession = z.infer<typeof ReadingSessionSchema>

const TotalsSchema = z.object({
  pages: z.number().int().nonnegative(),
  seconds: z.number().int().nonnegative(),
})

export type Totals = z.infer<typeof TotalsSchema>

export const DayActivitySchema = TotalsSchema.extend({ day: DaySchema })
export type DayActivity = z.infer<typeof DayActivitySchema>

// Statistics

export const BookStatsSchema = z.object({
  id: BookIdSchema,
  title: z.string(),
  format: z.enum(['pdf', 'epub']),
  progress: z.number().min(0).max(1),
  pages_read: z.number().int().nonnegative(),
  seconds: z.number().int().nonnegative(),
  last_read: DaySchema.nullable(),
})

export type BookStats = z.infer<typeof BookStatsSchema>

export const StatsSchema = z.object({
  today: DaySchema,
  // Days with activity inside the heatmap window, which starts at `heatmapStart(today)`.
  heatmap: z.array(DayActivitySchema),
  streak: z.object({
    current: z.number().int().nonnegative(),
    longest: z.number().int().nonnegative(),
  }),
  totals: z.object({ today: TotalsSchema, week: TotalsSchema, all: TotalsSchema }),
  books: z.array(BookStatsSchema),
})

export type Stats = z.infer<typeof StatsSchema>

// Translation. The reader saves one API key per provider. Main keeps the keys, and nothing here that
// main sends to the renderer holds one.

export const ProviderIdSchema = z.enum([
  'gateway',
  'openrouter',
  'openai',
  'anthropic',
  'local',
  'custom',
])

export type ProviderId = z.infer<typeof ProviderIdSchema>

// `local` is an app on this computer, which needs no key.
export const KeyedProviderSchema = ProviderIdSchema.exclude(['local'])
export type KeyedProviderId = z.infer<typeof KeyedProviderSchema>

const thisComputer = ['localhost', '127.0.0.1', '[::1]']

// The address without a trailing slash, so equal addresses are equal strings.
export const BaseUrlSchema = z
  .string()
  .trim()
  .max(2048, 'Use 2048 characters or fewer.')
  .transform((text, context) => {
    const url = URL.canParse(text) ? new URL(text) : null
    const reject = (message: string) => context.addIssue({ code: 'custom', message })

    if (!url || !['https:', 'http:'].includes(url.protocol))
      reject('Enter a URL that starts with https://.')
    else if (url.protocol === 'http:' && !thisComputer.includes(url.hostname))
      reject('Use https://. A URL with http:// works only for this computer.')
    else if (url.username || url.password || url.search || url.hash)
      reject('Use a URL without a user name, a password, a ? or a #.')
    else return url.origin + url.pathname.replace(/\/+$/, '')

    return z.NEVER
  })

// A key travels in an HTTP header, which takes only these characters.
export const ApiKeySchema = z
  .string()
  .trim()
  .min(8, 'Paste the whole key. It has at least 8 characters.')
  .max(512, 'Use a key of 512 characters or fewer.')
  .regex(/^[\x21-\x7e]*$/, 'A key has only letters, digits and symbols, with no spaces.')

export const SaveKeySchema = z.discriminatedUnion('provider', [
  z.object({ provider: KeyedProviderSchema.exclude(['custom']), key: ApiKeySchema }).strict(),
  z.object({ provider: z.literal('custom'), baseUrl: BaseUrlSchema, key: ApiKeySchema }).strict(),
])

export type SaveKey = z.infer<typeof SaveKeySchema>

export interface SavedKey {
  lastFour: string
  baseUrl: string
}

export type SavedKeys = Partial<Record<KeyedProviderId, SavedKey>>

// `checked` is false when the provider could not be asked about the key. `unavailable` means that
// this computer cannot encrypt it.
export type SaveKeyResult =
  | { status: 'saved'; checked: boolean; keys: SavedKeys }
  | { status: 'refused' }
  | { status: 'unavailable' }

// How much a model reasons before it answers, from the least to the most.
export const EffortSchema = z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
export type Effort = z.infer<typeof EffortSchema>

export const ModelIdSchema = z
  .string()
  .trim()
  .min(1, 'Enter a model ID.')
  .max(200, 'Use a model ID of 200 characters or fewer.')
  .regex(/^[\x21-\x7e]*$/, 'A model ID has only letters, digits and symbols, with no spaces.')

// `effort` is worked out when the reader chooses the model, so a translation never waits for the
// list. Null sends none.
export const ModelChoiceSchema = z
  .object({ model: ModelIdSchema, effort: EffortSchema.nullable() })
  .strict()

export type ModelChoice = z.infer<typeof ModelChoiceSchema>

// One model in a provider's list. Null stands for what the provider does not say. Prices are dollars
// per million tokens, and `releasedAt` is Unix time in seconds.
export interface ModelInfo {
  id: string
  name: string
  maker: string | null
  inputPrice: number | null
  outputPrice: number | null
  effort: Effort | null
  releasedAt: number | null
}

// `no-key` covers a saved key that does not decrypt. `unusable` is an answer without a list.
export type ListModelsFailure = 'no-key' | 'refused' | 'unreachable' | 'unusable'

export type ListModelsResult =
  { status: 'listed'; models: ModelInfo[] } | { status: 'failed'; reason: ListModelsFailure }

// An app on this computer that runs models, and that runs now. `models` is null when the app asks
// for a token before it lists them.
export interface LocalApp {
  name: string
  models: ModelInfo[] | null
}

// Any text, because the model reads it. "Spanish" and "the Spanish of Cuba" both work.
export const LanguageSchema = z
  .string()
  .trim()
  .min(1, 'Type a language.')
  .max(60, 'Use 60 characters or fewer.')
  .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u, 'Type the language on one line.')

// `choices` holds only the models that the reader chose. `modelInForce` adds the defaults.
export const TranslationSettingsSchema = z
  .object({
    // Null until the reader types one.
    language: LanguageSchema.nullable().default(null),
    provider: ProviderIdSchema.default('gateway'),
    choices: z.partialRecord(ProviderIdSchema, ModelChoiceSchema).default({}),
  })
  .strict()

export type TranslationSettings = z.infer<typeof TranslationSettingsSchema>

// Longest text that one request translates, in characters.
export const maxTranslation = 5000

export const TranslateSchema = z
  .object({ text: z.string().trim().min(1).max(maxTranslation), language: LanguageSchema })
  .strict()

export type Translate = z.infer<typeof TranslateSchema>

// `limited` means no credits left or too many requests. `unusable` is an answer without a whole
// translation. `rejected` is any other refusal, such as a model that does not exist. `not-running`
// and `model-gone` are only for `local`: no app runs, or none has the chosen model.
export type TranslateFailure =
  | 'no-key'
  | 'no-model'
  | 'refused'
  | 'limited'
  | 'unreachable'
  | 'timed-out'
  | 'unusable'
  | 'rejected'
  | 'not-running'
  | 'model-gone'

// `provider` is the name to show. `detail` is what the provider said for `limited` and `rejected`,
// the time limit for `timed-out` and the model for `model-gone`.
export type TranslateResult =
  | { status: 'translated'; text: string }
  | { status: 'canceled' }
  | { status: 'failed'; reason: TranslateFailure; provider: string; detail: string | null }

// Settings. One global record, owned by main and stored as a single JSON row.
// Every field has a default, so a record written before a later field existed still parses.
export const AppThemeSchema = z.enum(['system', 'light', 'dark'])
export type AppTheme = z.infer<typeof AppThemeSchema>

// The colour of the app's surfaces. `olive` is the original look, `graphite` has no tint. The CSS
// registry in `style.css` (`[data-color]`) holds what each one looks like.
export const AppColorSchema = z.enum([
  'olive',
  'graphite',
  'rose',
  'amber',
  'emerald',
  'cyan',
  'blue',
  'violet',
])

export type AppColor = z.infer<typeof AppColorSchema>

// `auto` follows the app theme.
export const ReadingThemeSchema = z.enum(['auto', 'light', 'sepia', 'dark', 'contrast'])
export type ReadingTheme = z.infer<typeof ReadingThemeSchema>

export const EpubFontSchema = z.enum(['serif', 'sans'])
export const EpubMarginsSchema = z.enum(['narrow', 'medium', 'wide'])

export const EpubTypographySchema = z
  .object({
    font: EpubFontSchema.default('serif'),
    fontSize: z.number().int().min(12).max(32).default(19),
    lineHeight: z.number().min(1.2).max(2.4).default(1.85),
    margins: EpubMarginsSchema.default('medium'),
  })
  .strict()

export type EpubTypography = z.infer<typeof EpubTypographySchema>

// Combinations that macOS, Electron's default menu or the PDF zoom already use.
const reservedShortcut = /(Ctrl|Meta)\+(.*\+)?[ACFHMQRVWXZ0]$|^Alt\+Meta\+I$/

export const shortcutTaken = 'Dogear or the system already uses this shortcut.'

// One canonical spelling per key combination, so equal strings are equal shortcuts.
export const ShortcutSchema = z
  .string()
  .regex(
    /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Meta\+)?([A-Z0-9]|F([1-9]|1[0-2]))$/,
    'Use a letter, a digit or a function key.',
  )
  .refine((shortcut) => !reservedShortcut.test(shortcut), shortcutTaken)
  .brand<'Shortcut'>()

export type Shortcut = z.infer<typeof ShortcutSchema>

// Start and Pause are not here: the timer never accepts both at once, so one shared key toggles it.
const separateShortcuts = [
  ['start', 'complete', 'Start and Complete cannot share a shortcut.'],
  ['pause', 'complete', 'Pause and Complete cannot share a shortcut.'],
  ['start', 'discard', 'Start and Discard cannot share a shortcut.'],
  ['pause', 'discard', 'Pause and Discard cannot share a shortcut.'],
  ['complete', 'discard', 'Complete and Discard cannot share a shortcut.'],
] as const

export const TimerShortcutsSchema = z
  .object({
    start: ShortcutSchema.prefault('Alt+S'),
    pause: ShortcutSchema.prefault('Alt+P'),
    complete: ShortcutSchema.prefault('Alt+C'),
    // Null until the reader chooses one.
    discard: ShortcutSchema.nullable().default(null),
  })
  .strict()
  .superRefine((shortcuts, context) => {
    for (const [one, other, message] of separateShortcuts)
      if (shortcuts[one] === shortcuts[other]) context.addIssue({ code: 'custom', message })
  })

export type TimerShortcuts = z.infer<typeof TimerShortcutsSchema>

export const SettingsSchema = z
  .object({
    appTheme: AppThemeSchema.default('system'),
    appColor: AppColorSchema.default('olive'),
    readingTheme: ReadingThemeSchema.default('auto'),
    // Manual adjustments on top of any reading theme. 1 is the theme as designed: contrast below 1
    // moves the text toward the page, brightness below 1 darkens the page.
    readingContrast: z.number().min(0).max(1).default(1),
    readingBrightness: z.number().min(0).max(1).default(1),
    epub: EpubTypographySchema.default(() => EpubTypographySchema.parse({})),
    timerShortcuts: TimerShortcutsSchema.default(() => TimerShortcutsSchema.parse({})),
    translation: TranslationSettingsSchema.default(() => TranslationSettingsSchema.parse({})),
  })
  .strict()

export type Settings = z.infer<typeof SettingsSchema>

// Reproduces the look the app had before settings existed.
export const defaultSettings: Settings = SettingsSchema.parse({})

// Export. The reader picks which of their marks go into the new file.

export const ExportOptionsSchema = z
  .object({
    highlights: z.boolean(),
    notes: z.boolean(),
    drawings: z.boolean(),
    colors: z.array(AnnotationColorSchema),
  })
  .strict()

export type ExportOptions = z.infer<typeof ExportOptionsSchema>

export const ExportRequestSchema = z
  .object({ id: BookIdSchema, options: ExportOptionsSchema })
  .strict()

export type ExportRequest = z.infer<typeof ExportRequestSchema>

// `unplaced` counts the marks whose passage was not found. An EPUB lists them in its Notes chapter.
export type ExportResult =
  { status: 'canceled' } | { status: 'saved'; file_name: string; unplaced: number }

// App updates

export const ReleaseSchema = z
  .object({
    version: z.string().min(1),
    notes: z.array(z.object({ title: z.string(), items: z.array(z.string()) }).strict()),
  })
  .strict()

export type Release = z.infer<typeof ReleaseSchema>

export const UpdateStateSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('unsupported'),
      reason: z.enum(['development', 'read-only-location']),
    })
    .strict(),
  z.object({ kind: z.literal('idle'), checkedAt: z.iso.datetime().nullable() }).strict(),
  z.object({ kind: z.literal('checking') }).strict(),
  z.object({ kind: z.literal('available'), release: ReleaseSchema }).strict(),
  z
    .object({
      kind: z.literal('downloading'),
      release: ReleaseSchema,
      received: z.number().nonnegative(),
      total: z.number().nonnegative(),
    })
    .strict(),
  z.object({ kind: z.literal('ready'), release: ReleaseSchema }).strict(),
  z.object({ kind: z.literal('installing'), release: ReleaseSchema }).strict(),
  z.discriminatedUnion('retry', [
    z.object({ kind: z.literal('error'), retry: z.literal('check'), message: z.string() }).strict(),
    z
      .object({
        kind: z.literal('error'),
        retry: z.literal('download'),
        message: z.string(),
        release: ReleaseSchema,
      })
      .strict(),
  ]),
])

export type UpdateState = z.infer<typeof UpdateStateSchema>

export const UpdateStatusSchema = z
  .object({ version: z.string().min(1), state: UpdateStateSchema })
  .strict()

export type UpdateStatus = z.infer<typeof UpdateStatusSchema>

// IPC API exposed through preload

export interface DogearAPI {
  platform: NodeJS.Platform

  recordPageVisit(input: PageVisit): Promise<void>
  saveReadingSession(input: ReadingSession): Promise<void>
  discardReadingSession(id: ReadingSession['id']): Promise<void>
  getStats(): Promise<Stats>

  getSettings(): Promise<Settings>
  // Sends the whole record and replaces the stored one, so repeating a save converges.
  saveSettings(input: Settings): Promise<Settings>

  listKeys(): Promise<SavedKeys>
  saveKey(input: SaveKey): Promise<SaveKeyResult>
  removeKey(provider: KeyedProviderId): Promise<SavedKeys>
  listModels(provider: KeyedProviderId): Promise<ListModelsResult>
  findLocalApps(): Promise<LocalApp[]>
  // Main runs one translation at a time, so a new one cancels the last.
  translate(input: Translate): Promise<TranslateResult>
  cancelTranslation(): Promise<void>

  listAnnotations(bookId: BookId): Promise<Annotation[]>
  createAnnotation(input: AnnotationDraft): Promise<Annotation>
  updateAnnotation(input: Annotation): Promise<Annotation>
  deleteAnnotation(input: z.infer<typeof AnnotationKeySchema>): Promise<void>

  saveCover(input: z.infer<typeof CoverSchema>): Promise<Book>
  listBooks(): Promise<Book[]>
  importBooks(): Promise<Book[]>
  importDrop(files: File[]): Promise<Book[]>
  openBook(id: BookId): Promise<Book>
  // The record once its details have been read from the file. Start an edit from this one: a record
  // from `listBooks` can be older, and saving it whole would clear what main read since.
  getBook(id: BookId): Promise<Book>
  // Settles once main has read the details of the books imported before Dogear kept them. True
  // means that there were some, so an earlier `listBooks` can be out of date.
  missingDetailsRead(): Promise<boolean>
  // Replaces every detail of the book, so repeating a save converges.
  saveDetails(input: z.infer<typeof SaveDetailsSchema>): Promise<SavedDetails>
  saveProgress(progress: ReadingProgress): Promise<void>
  exportBook(input: ExportRequest): Promise<ExportResult>

  getUpdate(): Promise<UpdateStatus>
  checkForUpdate(): Promise<void>
  downloadUpdate(): Promise<void>
  installUpdate(): Promise<void>
  onUpdate(listener: (status: UpdateStatus) => void): () => void
}

export const bookUrl = (id: BookId): string => `dogear://book/${id}`

export const coverUrl = (id: BookId): string => `dogear://cover/${id}`

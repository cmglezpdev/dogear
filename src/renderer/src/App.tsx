import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import appIcon from '@resources/icons/icon-256.png'
import {
  BookOpen,
  Plus,
  ArrowLeft,
  PanelRight,
  Pencil,
  ChartNoAxesColumn,
  SettingsIcon,
} from 'lucide-react'
import {
  detailsOf,
  type Book,
  type BookDetails,
  type BookId,
  type Locator,
  type PageVisit,
  type ReadingProgress,
  type ReadingSession,
  type Settings,
} from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from 'sonner'
import { PdfReader } from './readers/PdfReader'
import { EpubReader } from './readers/EpubReader'
import type { PanelTab, ReaderPanel } from './readers/NotesPanel'
import { StatsView } from './stats/StatsView'
import { formatDuration } from '@shared/format'
import { BookCover } from './library/BookCover'
import { useCovers } from './library/covers'
import { ExportBook } from './library/ExportBook'
import { DetailsForm } from './details/DetailsForm'
import { RenameBook } from './details/RenameBook'
import type { DetailsDraft } from './details/draft'
import { ReadingTimer } from './timer/ReadingTimer'
import { clockText } from './timer/reducer'
import type { EndedSession } from './timer/useReadingTimer'
import { Appearance } from './settings/Appearance'
import { SettingsView } from './settings/SettingsView'
import { AboutPage } from './about/AboutPage'
import type { ReadingAdjust } from './readers/themes'
import { useProviderKeys } from './translation/useProviderKeys'
import { UpdateButton } from './updates/UpdateButton'
import { applyAppColor } from './settings/appColor'
import { hingeOf, transition } from './viewTransition'

// `focus` is the card that owns the shared `book-surface` transition name.
type View =
  | { kind: 'library'; focus: string | null }
  | { kind: 'reader'; book: Book }
  | { kind: 'stats' }
  | { kind: 'settings' }
  | { kind: 'about' }

const pageTitles = { stats: 'Statistics', settings: 'Settings', about: 'About' }

// Brings the card into view inside the transition update, so the new snapshot contains it.
const showCard = (element: HTMLElement | null): void =>
  element?.scrollIntoView({ block: 'nearest', behavior: 'instant' })

// One toast per session, so its failed saves share it and a completed save can close it.
const saveFailedToast = (id: ReadingSession['id']): string => `reading-time-failed-${id}`

const saveFailedText = (error: unknown): string =>
  `Could not save your reading time. ${String(error)}`

export function App({ initialSettings }: { initialSettings: Settings }) {
  // Library and navigation state
  const [books, setBooks] = useState<Book[]>([])
  const [view, setView] = useState<View>({ kind: 'library', focus: null })
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [tab, setTab] = useState<PanelTab | null>(null)
  const [settings, setSettings] = useState<Settings>(initialSettings)

  // The last position a reader reported, newer than the `Book` it was opened with.
  const latest = useRef<{ id: string; locator: Locator } | null>(null)

  const locatorOf = (book: Book): Locator | null =>
    latest.current?.id === book.id ? latest.current.locator : book.locator

  // Persistence callbacks
  const saveProgress = useCallback((progress: ReadingProgress) => {
    latest.current = { id: progress.id, locator: progress.locator }

    void window.dogear
      .saveProgress(progress)
      .catch((error) => toast.error(`Could not save your position. ${String(error)}`))
  }, [])

  const recordVisit = useCallback((visit: PageVisit) => {
    void window.dogear
      .recordPageVisit(visit)
      .catch((error) => toast.error(`Could not record your reading. ${String(error)}`))
  }, [])

  const saveSession = useCallback((session: ReadingSession) => {
    void window.dogear
      .saveReadingSession(session)
      .catch((error) => toast.error(saveFailedText(error), { id: saveFailedToast(session.id) }))
  }, [])

  // Settings. Main owns the record and applies the app theme; the renderer shows it at once.
  // main.tsx loads the record before the first render and sets the app colour.
  useEffect(() => {
    applyAppColor(settings.appColor)
  }, [settings.appColor])

  // A save shows at once. When the latest save fails, the last record main stored comes back.
  const stored = useRef(initialSettings)
  const saves = useRef(0)

  const saveSettings = useCallback((next: Settings) => {
    const save = ++saves.current

    setSettings(next)

    void window.dogear.saveSettings(next).then(
      (record) => {
        stored.current = record
      },
      (error) => {
        toast.error(`Could not save your settings. ${String(error)}`)

        if (save === saves.current) setSettings(stored.current)
      },
    )
  }, [])

  const providerKeys = useProviderKeys()

  // Contrast and brightness. A slider drags a preview, which only the EPUB follows, and a release
  // saves it. A PDF draws each mounted page again for every change, so it waits for the release.
  const [preview, setPreview] = useState<ReadingAdjust | null>(null)

  const saved: ReadingAdjust = {
    contrast: settings.readingContrast,
    brightness: settings.readingBrightness,
  }

  const adjustReading = (next: ReadingAdjust, commit: boolean): void => {
    if (!commit) {
      setPreview(next)

      return
    }

    saveSettings({
      ...settings,
      readingContrast: next.contrast,
      readingBrightness: next.brightness,
    })

    setPreview(null)
  }

  // A drag can end with no release on the slider (Escape, a cancelled pointer), which would leave
  // the reader on a value that was never saved. Closing the popover saves what the reader shows.
  const settleReading = (): void => {
    if (preview && (preview.contrast !== saved.contrast || preview.brightness !== saved.brightness))
      adjustReading(preview, true)
    else setPreview(null)
  }

  // Library list
  const refresh = useCallback(async () => setBooks(await window.dogear.listBooks()), [])

  useEffect(() => {
    const load = async (): Promise<void> => {
      await refresh()

      if (await window.dogear.missingDetailsRead()) await refresh()
    }

    void load().catch((error) => toast.error(String(error)))
  }, [refresh])

  useCovers(books, setBooks)

  // Completed and discarded reading time. Their toasts outlive the reader, so a change can land
  // while the library or the statistics are on screen.
  const [statsRevision, setStatsRevision] = useState(0)

  const reloadReadingTime = (): void => {
    setStatsRevision((revision) => revision + 1)
    void refresh()
  }

  const completeSession = (completed: EndedSession | null): void => {
    if (!completed) {
      toast('Nothing saved. The timer ran for less than a second.')

      return
    }

    const session = completed.session()

    void window.dogear.saveReadingSession(session).then(
      () => {
        toast.dismiss(saveFailedToast(session.id))
        toast.success(`Saved ${clockText(session.seconds)} of reading time`)
        reloadReadingTime()
      },
      // The timer is idle by now, so this toast can hold the only copy of the time.
      (error) =>
        toast.error(saveFailedText(error), {
          id: saveFailedToast(session.id),
          duration: Infinity,
          closeButton: true,
          action: {
            label: 'Retry',
            onClick: (event) => {
              // Keeps the toast open until a save succeeds.
              event.preventDefault()
              completeSession(completed)
            },
          },
        }),
    )
  }

  const discardSession = (discarded: EndedSession | null): void => {
    if (!discarded) {
      toast('Reading time discarded')

      return
    }

    void window.dogear.discardReadingSession(discarded.id).then(
      () => {
        toast('Reading time discarded', {
          duration: 10_000,
          action: { label: 'Undo', onClick: () => completeSession(discarded) },
        })

        reloadReadingTime()
      },
      (error) =>
        toast.error(`Could not discard your reading time. ${String(error)}`, {
          duration: 10_000,
          action: { label: 'Retry', onClick: () => discardSession(discarded) },
        }),
    )
  }

  const openBook = (id: BookId): void => {
    setView({ kind: 'library', focus: id })

    void window.dogear
      .openBook(id)
      .then((book) =>
        transition(() => setView({ kind: 'reader', book }), {
          direction: 'open',
          hinge: hingeOf(locatorOf(book)),
        }),
      )
      .catch((error) => toast.error(String(error)))
  }

  // The reader closes as it does for the library, so it saves the position and the running timer.
  const translation = {
    language: settings.translation.language,
    openSettings: () => {
      setView({ kind: 'settings' })
      void refresh()
    },
  }

  // Details
  const [drafts, setDrafts] = useState<Partial<Record<BookId, DetailsDraft>>>({})

  const saveDetails = async (id: BookId, changes: Partial<BookDetails>): Promise<boolean> => {
    try {
      const current = detailsOf(await window.dogear.getBook(id))

      const { book, file } = await window.dogear.saveDetails({
        id,
        details: { ...current, ...changes },
      })

      const details = detailsOf(book)

      setBooks((books) => books.map((item) => (item.id === id ? { ...item, ...details } : item)))

      setView((view) =>
        view.kind === 'reader' && view.book.id === id
          ? { ...view, book: { ...view.book, ...details } }
          : view,
      )

      if (file !== 'written')
        toast.warning('The details are saved in Dogear, but the file itself was not updated.', {
          description:
            file === 'locked'
              ? 'This PDF is locked against changes.'
              : 'Dogear could not change this file safely, so it left it as it was.',
        })

      return true
    } catch (error) {
      toast.error(`Could not save the details. ${String(error)}`)

      return false
    }
  }

  const readerPanel = (book: Book): ReaderPanel | null =>
    tab && {
      tab,
      onTab: setTab,
      details: (
        <DetailsForm
          key={book.id}
          book={book}
          draft={drafts[book.id] ?? {}}
          onDraft={(draft) => setDrafts((drafts) => ({ ...drafts, [book.id]: draft }))}
          onSave={async (details) => {
            const submitted = drafts[book.id]

            // Text typed while the save ran stays in the draft.
            if (await saveDetails(book.id, details))
              setDrafts((drafts) =>
                drafts[book.id] === submitted ? { ...drafts, [book.id]: {} } : drafts,
              )
          }}
        />
      ),
    }

  // Import
  const importBooks = async (files?: File[]): Promise<void> => {
    setBusy(true)

    try {
      if (files) await window.dogear.importDrop(files)
      else await window.dogear.importBooks()

      await refresh()
    } catch (error) {
      toast.error(`Could not import the book. ${String(error)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="app"
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (
          !event.currentTarget.contains(
            event.relatedTarget instanceof Node ? event.relatedTarget : null,
          )
        )
          setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        void importBooks(Array.from(event.dataTransfer.files))
      }}
    >
      {/* Top bar */}
      <header className="topbar">
        {view.kind !== 'library' ? (
          <Button
            variant="ghost"
            onClick={() => {
              if (view.kind === 'about') {
                setView({ kind: 'settings' })

                return
              }

              if (view.kind === 'reader') {
                const focus = view.book.id

                transition(() => setView({ kind: 'library', focus }), {
                  direction: 'close',
                  hinge: hingeOf(locatorOf(view.book)),
                })
              } else setView({ kind: 'library', focus: null })

              void refresh()
            }}
          >
            <ArrowLeft size={17} /> {view.kind === 'about' ? 'Settings' : 'Library'}
          </Button>
        ) : (
          // At the minimum width the update button needs the room of the name, which wraps out of
          // sight. On Windows the window buttons would cover the last button otherwise.
          <div
            className={cn(
              'brand',
              window.dogear.platform === 'win32' &&
                'h-9 min-w-9 flex-wrap overflow-y-clip [&>span]:leading-none',
            )}
          >
            <img src={appIcon} alt="" className="size-9" />
            <span>Dogear</span>
          </div>
        )}

        {view.kind === 'library' ? (
          <span className="local-label truncate">Your reading space</span>
        ) : (
          <span className="reader-title">
            {view.kind === 'reader' ? view.book.title : pageTitles[view.kind]}
          </span>
        )}

        <div className="topbar-actions">
          {view.kind === 'reader' ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Edit details"
                    onClick={() => setTab('details')}
                  >
                    <Pencil size={18} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Edit details</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Show panel"
                    aria-expanded={tab !== null}
                    onClick={() => setTab(tab ? null : 'notes')}
                  >
                    <PanelRight size={18} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Show panel</TooltipContent>
              </Tooltip>
            </>
          ) : (
            view.kind === 'library' && (
              <>
                <Button variant="outline" onClick={() => setView({ kind: 'stats' })}>
                  <ChartNoAxesColumn size={17} /> Statistics
                </Button>
                <Button disabled={busy} onClick={() => void importBooks()}>
                  <Plus size={17} />
                  {busy ? 'Importing…' : 'Import'}
                </Button>
                <UpdateButton />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Settings"
                      onClick={() => setView({ kind: 'settings' })}
                    >
                      <SettingsIcon size={18} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Settings</TooltipContent>
                </Tooltip>
              </>
            )
          )}

          <Appearance
            settings={settings}
            adjust={preview ?? saved}
            onAdjust={adjustReading}
            onClose={settleReading}
            format={view.kind === 'reader' ? view.book.format : null}
            onChange={saveSettings}
          />
        </div>
      </header>

      {/* Main view: reader, statistics, settings, about or library */}
      {view.kind === 'reader' ? (
        <div className="reader-layout">
          {view.book.format === 'pdf' ? (
            <PdfReader
              key={view.book.id}
              book={view.book}
              panel={readerPanel(view.book)}
              theme={settings.readingTheme}
              adjust={saved}
              translation={translation}
              onProgress={saveProgress}
              onVisit={recordVisit}
            />
          ) : (
            <EpubReader
              key={view.book.id}
              book={view.book}
              panel={readerPanel(view.book)}
              theme={settings.readingTheme}
              adjust={preview ?? saved}
              typography={settings.epub}
              translation={translation}
              onProgress={saveProgress}
              onVisit={recordVisit}
            />
          )}

          <ReadingTimer
            key={view.book.id}
            bookId={view.book.id}
            format={view.book.format}
            shortcuts={settings.timerShortcuts}
            onSave={saveSession}
            onComplete={completeSession}
            onDiscard={discardSession}
          />
        </div>
      ) : view.kind === 'stats' ? (
        <StatsView revision={statsRevision} />
      ) : view.kind === 'settings' ? (
        <SettingsView
          settings={settings}
          providerKeys={providerKeys}
          onChange={saveSettings}
          onAbout={() => setView({ kind: 'about' })}
        />
      ) : view.kind === 'about' ? (
        <AboutPage />
      ) : (
        <main className="library">
          {/* Library */}
          <div className="library-heading">
            <div>
              <p className="eyebrow">ONE BOOK AT A TIME</p>
              <h1>Your library</h1>
            </div>
            <p>
              {books.length} {books.length === 1 ? 'book' : 'books'}
            </p>
          </div>

          {books.length ? (
            <div className="book-grid">
              {books.map((item) => (
                <div key={item.id} className="group relative grid max-w-[245px]">
                  <Button
                    variant="ghost"
                    className="book-card flex h-auto max-w-[245px] flex-col items-stretch justify-start gap-0 rounded-lg p-0 text-left font-normal whitespace-normal hover:bg-transparent dark:hover:bg-transparent"
                    ref={item.id === view.focus ? showCard : undefined}
                    onClick={() => openBook(item.id)}
                  >
                    <BookCover key={item.cover} book={item} surface={item.id === view.focus} />

                    <div className="book-info">
                      <Tooltip delayDuration={500} disableHoverableContent>
                        <TooltipTrigger asChild>
                          <h2 id={`book-title-${item.id}`} className="line-clamp-2 wrap-anywhere">
                            {item.title}
                          </h2>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs wrap-anywhere">
                          {item.title}
                        </TooltipContent>
                      </Tooltip>
                      <Tooltip delayDuration={500} disableHoverableContent>
                        <TooltipTrigger asChild>
                          <p className="truncate">{item.author ?? 'Unknown author'}</p>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs wrap-anywhere">
                          {item.author ?? 'Unknown author'}
                        </TooltipContent>
                      </Tooltip>
                      <Progress
                        value={item.progress * 100}
                        aria-label={`Progress for ${item.title}`}
                        className="mt-auto mb-1.5 h-[3px] bg-border [&_[data-slot=progress-indicator]]:bg-progress"
                      />
                      <span>{Math.round(item.progress * 100)}% read</span>
                      <span>
                        {formatDuration(item.seconds_read)} reading · {item.note_count}{' '}
                        {item.note_count === 1 ? 'note' : 'notes'}
                      </span>
                    </div>
                  </Button>

                  <ExportBook book={item} />
                  <RenameBook
                    book={item}
                    titleId={`book-title-${item.id}`}
                    className="absolute top-2.5 left-12 opacity-0 shadow-sm group-hover:opacity-100 hover:bg-secondary focus-visible:opacity-100 data-open:opacity-100"
                    onRename={(title) => saveDetails(item.id, { title })}
                    onAllDetails={(title) => {
                      if (title !== item.title)
                        setDrafts((drafts) => ({
                          ...drafts,
                          [item.id]: { ...drafts[item.id], title },
                        }))

                      setTab('details')
                      openBook(item.id)
                    }}
                  />
                </div>
              ))}
            </div>
          ) : (
            <Empty className="gap-0 px-2.5 py-[70px] md:px-2.5 md:py-[70px]">
              <EmptyMedia className="mb-[25px] size-[90px] rounded-full bg-empty-media text-empty-media-foreground">
                <BookOpen size={38} strokeWidth={1.2} />
              </EmptyMedia>
              <EmptyTitle className="font-serif text-[25px] font-normal">
                Your next read starts here
              </EmptyTitle>
              <EmptyDescription className="my-3.5 mb-[25px] text-sm leading-[1.9]">
                Import a PDF or EPUB, or drag it into this window.
                <br />
                We'll save a copy and remember where you left off.
              </EmptyDescription>
              <Button variant="outline" disabled={busy} onClick={() => void importBooks()}>
                <Plus size={16} /> Import a book
              </Button>
              <span className="mt-[35px] text-[11px] text-muted-foreground">
                On your device. Always at hand.
              </span>
            </Empty>
          )}
        </main>
      )}

      {/* Drop overlay */}
      {dragging && <div className="drop-overlay">Drop your books here</div>}
    </div>
  )
}

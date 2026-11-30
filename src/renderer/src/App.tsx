import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Plus, ArrowLeft, PanelRight, ChartNoAxesColumn } from 'lucide-react'
import {
  type Book,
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
import { StatsView } from './stats/StatsView'
import { formatDuration } from '@shared/format'
import { BookCover } from './library/BookCover'
import { useCovers } from './library/covers'
import { ReadingTimer } from './timer/ReadingTimer'
import { Appearance } from './settings/Appearance'
import type { ReadingAdjust } from './readers/themes'
import { applyAppColor } from './settings/appColor'

export function App({ initialSettings }: { initialSettings: Settings }) {
  // Library and navigation state
  const [books, setBooks] = useState<Book[]>([])
  const [book, setBook] = useState<Book | null>(null)
  const [stats, setStats] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [panel, setPanel] = useState(false)
  const [settings, setSettings] = useState<Settings>(initialSettings)

  // Persistence callbacks
  const saveProgress = useCallback((progress: ReadingProgress) => {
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
      .catch((error) => toast.error(`Could not save your reading time. ${String(error)}`))
  }, [])

  // Settings. Main owns the record and applies the app theme; the renderer shows it at once.
  // main.tsx loads the record before the first render and sets the app colour.
  useEffect(() => {
    applyAppColor(settings.appColor)
  }, [settings.appColor])

  const saveSettings = useCallback((next: Settings) => {
    setSettings(next)

    void window.dogear.saveSettings(next).catch((error) => {
      toast.error(`Could not save your settings. ${String(error)}`)
      void window.dogear.getSettings().then(setSettings)
    })
  }, [])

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

  // Library list
  const refresh = useCallback(async () => setBooks(await window.dogear.listBooks()), [])

  useEffect(() => {
    void refresh().catch((error) => toast.error(String(error)))
  }, [refresh])

  useCovers(books, setBooks)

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
        {book || stats ? (
          <Button
            variant="ghost"
            onClick={() => {
              setBook(null)
              setStats(false)
              void refresh()
            }}
          >
            <ArrowLeft size={17} /> Library
          </Button>
        ) : (
          <div className="brand">
            <BookOpen size={24} />
            <span>dogear</span>
          </div>
        )}

        {book ? (
          <span className="reader-title">{book.title}</span>
        ) : stats ? (
          <span className="reader-title">Statistics</span>
        ) : (
          <span className="local-label">Your reading space</span>
        )}

        <div className="topbar-actions">
          {book ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Show panel"
                  aria-expanded={panel}
                  onClick={() => setPanel(!panel)}
                >
                  <PanelRight size={18} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Show panel</TooltipContent>
            </Tooltip>
          ) : (
            !stats && (
              <>
                <Button variant="outline" onClick={() => setStats(true)}>
                  <ChartNoAxesColumn size={17} /> Statistics
                </Button>
                <Button disabled={busy} onClick={() => void importBooks()}>
                  <Plus size={17} />
                  {busy ? 'Importing…' : 'Import'}
                </Button>
              </>
            )
          )}

          <Appearance
            settings={settings}
            adjust={preview ?? saved}
            onAdjust={adjustReading}
            format={book?.format ?? null}
            onChange={saveSettings}
          />
        </div>
      </header>

      {/* Main view: reader, statistics or library */}
      {book ? (
        <div className="reader-layout">
          {book.format === 'pdf' ? (
            <PdfReader
              key={book.id}
              book={book}
              panel={panel}
              theme={settings.readingTheme}
              adjust={saved}
              onProgress={saveProgress}
              onVisit={recordVisit}
            />
          ) : (
            <EpubReader
              key={book.id}
              book={book}
              panel={panel}
              theme={settings.readingTheme}
              adjust={preview ?? saved}
              typography={settings.epub}
              onProgress={saveProgress}
              onVisit={recordVisit}
            />
          )}

          <ReadingTimer key={book.id} bookId={book.id} format={book.format} onSave={saveSession} />
        </div>
      ) : stats ? (
        <StatsView />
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
                <Button
                  variant="ghost"
                  className="book-card block h-auto max-w-[245px] rounded-lg p-0 text-left font-normal whitespace-normal hover:bg-transparent dark:hover:bg-transparent"
                  key={item.id}
                  onClick={() => {
                    void window.dogear
                      .openBook(item.id)
                      .then(setBook)
                      .catch((error) => toast.error(String(error)))
                  }}
                >
                  <BookCover key={item.cover} book={item} />

                  <div className="book-info">
                    <h2>{item.title}</h2>
                    <p>{item.author ?? 'Unknown author'}</p>
                    <Progress
                      value={item.progress * 100}
                      aria-label={`Progress for ${item.title}`}
                      className="mb-1.5 h-[3px] bg-border [&_[data-slot=progress-indicator]]:bg-progress"
                    />
                    <span>{Math.round(item.progress * 100)}% read</span>
                    <span>
                      {formatDuration(item.seconds_read)} reading · {item.note_count}{' '}
                      {item.note_count === 1 ? 'note' : 'notes'}
                    </span>
                  </div>
                </Button>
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

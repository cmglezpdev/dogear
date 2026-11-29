import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Plus, ArrowLeft, PanelRight, ChartNoAxesColumn } from 'lucide-react'
import type { Book, PageVisit, ReadingProgress, ReadingSession } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from 'sonner'
import { PdfReader } from './readers/PdfReader'
import { EpubReader } from './readers/EpubReader'
import { StatsView } from './stats/StatsView'
import { formatDuration } from '@shared/format'
import { ReadingTimer } from './timer/ReadingTimer'

export function App() {
  // Library and navigation state
  const [books, setBooks] = useState<Book[]>([])
  const [book, setBook] = useState<Book | null>(null)
  const [stats, setStats] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [panel, setPanel] = useState(false)

  // Persistence callbacks
  const saveProgress = useCallback((progress: ReadingProgress) => {
    void window.dogear
      .saveProgress(progress)
      .catch((error) => toast.error(`No se pudo guardar la posición. ${String(error)}`))
  }, [])

  const recordVisit = useCallback((visit: PageVisit) => {
    void window.dogear
      .recordPageVisit(visit)
      .catch((error) => toast.error(`No se pudo registrar la lectura. ${String(error)}`))
  }, [])

  const saveSession = useCallback((session: ReadingSession) => {
    void window.dogear
      .saveReadingSession(session)
      .catch((error) => toast.error(`No se pudo guardar el tiempo de lectura. ${String(error)}`))
  }, [])

  // Library list
  const refresh = useCallback(async () => setBooks(await window.dogear.listBooks()), [])

  useEffect(() => {
    void refresh().catch((error) => toast.error(String(error)))
  }, [refresh])

  // Import
  const importBooks = async (files?: File[]): Promise<void> => {
    setBusy(true)

    try {
      if (files) await window.dogear.importDrop(files)
      else await window.dogear.importBooks()

      await refresh()
    } catch (error) {
      toast.error(`No se pudo importar el libro. ${String(error)}`)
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
            <ArrowLeft size={17} /> Biblioteca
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
          <span className="reader-title">Estadísticas</span>
        ) : (
          <span className="local-label">Tu espacio de lectura</span>
        )}

        {book ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Mostrar panel"
                aria-expanded={panel}
                onClick={() => setPanel(!panel)}
              >
                <PanelRight size={18} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Mostrar panel</TooltipContent>
          </Tooltip>
        ) : stats ? (
          <span className="topbar-spacer" />
        ) : (
          <div className="topbar-actions">
            <Button variant="outline" onClick={() => setStats(true)}>
              <ChartNoAxesColumn size={17} /> Estadísticas
            </Button>
            <Button disabled={busy} onClick={() => void importBooks()}>
              <Plus size={17} />
              {busy ? 'Importando…' : 'Importar'}
            </Button>
          </div>
        )}
      </header>

      {/* Main view: reader, statistics or library */}
      {book ? (
        <div className="reader-layout">
          {book.format === 'pdf' ? (
            <PdfReader
              key={book.id}
              book={book}
              panel={panel}
              onProgress={saveProgress}
              onVisit={recordVisit}
            />
          ) : (
            <EpubReader
              key={book.id}
              book={book}
              panel={panel}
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
              <p className="eyebrow">UN LIBRO A LA VEZ</p>
              <h1>Tu biblioteca</h1>
            </div>
            <p>
              {books.length} {books.length === 1 ? 'libro' : 'libros'}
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
                  <div className={`book-cover ${item.format}`}>
                    <Badge
                      variant="outline"
                      className="w-fit border-current/20 text-[10px] tracking-[2px] text-inherit"
                    >
                      {item.format.toUpperCase()}
                    </Badge>
                    <BookOpen className="size-[42px]" strokeWidth={1} />
                    <strong>{item.title}</strong>
                  </div>

                  <div className="book-info">
                    <h2>{item.title}</h2>
                    <p>{item.author ?? 'Autor desconocido'}</p>
                    <Progress
                      value={item.progress * 100}
                      aria-label={`Progreso de ${item.title}`}
                      className="mb-1.5 h-[3px] bg-border [&_[data-slot=progress-indicator]]:bg-progress"
                    />
                    <span>{Math.round(item.progress * 100)}% leído</span>
                    <span>
                      {formatDuration(item.seconds_read)} de lectura · {item.note_count}{' '}
                      {item.note_count === 1 ? 'nota' : 'notas'}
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
                Tu próxima lectura empieza aquí
              </EmptyTitle>
              <EmptyDescription className="my-3.5 mb-[25px] text-sm leading-[1.9]">
                Importa un PDF o EPUB, o arrástralo a esta ventana.
                <br />
                Guardaremos una copia y recordaremos dónde te quedaste.
              </EmptyDescription>
              <Button variant="outline" disabled={busy} onClick={() => void importBooks()}>
                <Plus size={16} /> Importar un libro
              </Button>
              <span className="mt-[35px] text-[11px] text-muted-foreground">
                Solo en tu equipo. Siempre a mano.
              </span>
            </Empty>
          )}
        </main>
      )}

      {/* Drop overlay */}
      {dragging && <div className="drop-overlay">Suelta tus libros aquí</div>}
    </div>
  )
}

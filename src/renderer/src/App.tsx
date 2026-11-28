import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Plus, ArrowLeft, PanelRight, ChartNoAxesColumn } from 'lucide-react'
import type { Book, PageVisit, ReadingProgress, ReadingSession } from '../../shared/contracts'
import { Button } from './components/ui/button'
import { PdfReader } from './readers/PdfReader'
import { EpubReader } from './readers/EpubReader'
import { StatsView } from './stats/StatsView'
import { formatDuration } from '../../shared/format'
import { ReadingTimer } from './timer/ReadingTimer'
export function App() {
  const [books, setBooks] = useState<Book[]>([])
  const [book, setBook] = useState<Book | null>(null)
  const [stats, setStats] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [panel, setPanel] = useState(false)
  const saveProgress = useCallback((progress: ReadingProgress) => {
    void window.dogear
      .saveProgress(progress)
      .catch((error) => setError(`No se pudo guardar la posición. ${String(error)}`))
  }, [])
  const recordVisit = useCallback((visit: PageVisit) => {
    void window.dogear
      .recordPageVisit(visit)
      .catch((error) => setError(`No se pudo registrar la lectura. ${String(error)}`))
  }, [])
  const saveSession = useCallback((session: ReadingSession) => {
    void window.dogear
      .saveReadingSession(session)
      .catch((error) => setError(`No se pudo guardar el tiempo de lectura. ${String(error)}`))
  }, [])
  const refresh = useCallback(async () => setBooks(await window.dogear.listBooks()), [])
  useEffect(() => {
    void refresh().catch((error) => setError(String(error)))
  }, [refresh])
  const importBooks = async (files?: File[]): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      if (files) await window.dogear.importDrop(files)
      else await window.dogear.importBooks()
      await refresh()
    } catch (error) {
      setError(`No se pudo importar el libro. ${String(error)}`)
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
          <Button
            variant="ghost"
            size="icon"
            aria-label="Mostrar panel"
            aria-expanded={panel}
            onClick={() => setPanel(!panel)}
          >
            <PanelRight size={18} />
          </Button>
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
      {error && (
        <div role="alert" className="error">
          {error}
          <Button variant="ghost" onClick={() => setError('')}>
            Cerrar
          </Button>
        </div>
      )}
      {book ? (
        <div className="reader-layout">
          {book.format === 'pdf' ? (
            <PdfReader key={book.id} book={book} panel={panel} onProgress={saveProgress} onVisit={recordVisit} />
          ) : (
            <EpubReader key={book.id} book={book} panel={panel} onProgress={saveProgress} onVisit={recordVisit} />
          )}
          <ReadingTimer key={book.id} bookId={book.id} format={book.format} onSave={saveSession} />
        </div>
      ) : stats ? (
        <StatsView />
      ) : (
        <main className="library">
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
                <button
                  className="book-card"
                  key={item.id}
                  onClick={() => {
                    void window.dogear
                      .openBook(item.id)
                      .then(setBook)
                      .catch((error) => setError(String(error)))
                  }}
                >
                  <div className={`book-cover ${item.format}`}>
                    <span>{item.format.toUpperCase()}</span>
                    <BookOpen size={42} strokeWidth={1} />
                    <strong>{item.title}</strong>
                  </div>
                  <div className="book-info">
                    <h2>{item.title}</h2>
                    <p>{item.author ?? 'Autor desconocido'}</p>
                    <div className="progress-track">
                      <div style={{ width: `${item.progress * 100}%` }} />
                    </div>
                    <span>{Math.round(item.progress * 100)}% leído</span>
                    <span>{formatDuration(item.seconds_read)} de lectura · {item.note_count} {item.note_count === 1 ? 'nota' : 'notas'}</span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon">
                <BookOpen size={38} strokeWidth={1.2} />
              </div>
              <h2>Tu próxima lectura empieza aquí</h2>
              <p>
                Importa un PDF o EPUB, o arrástralo a esta ventana.
                <br />
                Guardaremos una copia y recordaremos dónde te quedaste.
              </p>
              <Button variant="outline" disabled={busy} onClick={() => void importBooks()}>
                <Plus size={16} /> Importar un libro
              </Button>
              <span>Solo en tu equipo. Siempre a mano.</span>
            </div>
          )}
        </main>
      )}
      {dragging && <div className="drop-overlay">Suelta tus libros aquí</div>}
    </div>
  )
}

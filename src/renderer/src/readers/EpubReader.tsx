import { useEffect, useRef, useState } from 'react'
import { View, type TocItem } from 'foliate-js/view.js'
import { z } from 'zod'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { bookUrl, type Book, type ReadingProgress } from '../../../shared/contracts'
import { Button } from '../components/ui/button'
const RelocationSchema = z.object({
  cfi: z.string().min(1),
  fraction: z.number(),
  tocItem: z.object({ label: z.string() }).nullish(),
})
interface Props {
  book: Book
  panel: boolean
  onProgress?: (progress: ReadingProgress) => void
}
export function EpubReader({ book, panel, onProgress }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const view = useRef<View | null>(null)
  const callback = useRef(onProgress)
  callback.current = onProgress
  const [toc, setToc] = useState<TocItem[]>([])
  const [label, setLabel] = useState('')
  const [progress, setProgress] = useState(book.progress)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [navigating, setNavigating] = useState(false)
  const navigationBusy = useRef(false)
  const [cfi, setCfi] = useState('')
  useEffect(() => {
    const host = container.current
    if (!host) return
    const element = new View()
    view.current = element
    host.append(element)
    let cancelled = false
    const theme = window.matchMedia('(prefers-color-scheme: dark)')
    const applyStyles = (): void =>
      element.renderer?.setStyles(`
      :root { color-scheme: ${theme.matches ? 'dark' : 'light'}; }
      html { color: ${theme.matches ? '#e3e5db' : '#292b26'}; background: ${theme.matches ? '#20221e' : '#f8f7f3'}; }
      body { font-family: Georgia, 'Times New Roman', serif; font-size: 19px; line-height: 1.85; }
      h1,h2,h3 { line-height: 1.35; font-weight: 400; } a { color: inherit; }
    `)
    const navigate = (direction: 'next' | 'prev'): void => {
      if (navigationBusy.current) return
      navigationBusy.current = true
      setNavigating(true)
      void element[direction]()
        .catch((error) => setError(String(error)))
        .finally(() => {
          navigationBusy.current = false
          if (!cancelled) setNavigating(false)
        })
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement)
        return
      if (['ArrowRight', 'PageDown', ' '].includes(event.key)) {
        event.preventDefault()
        navigate('next')
      }
      if (['ArrowLeft', 'PageUp'].includes(event.key)) {
        event.preventDefault()
        navigate('prev')
      }
    }
    const onLoad = (event: Event): void => {
      if (!(event instanceof CustomEvent)) return
      const detail: unknown = event.detail
      if (typeof detail === 'object' && detail && 'doc' in detail) {
        const doc = detail.doc
        if (
          doc &&
          typeof doc === 'object' &&
          'addEventListener' in doc &&
          typeof doc.addEventListener === 'function'
        )
          doc.addEventListener('keydown', onKey)
      }
    }
    const relocate = (event: Event): void => {
      if (cancelled || !(event instanceof CustomEvent)) return
      const result = RelocationSchema.safeParse(event.detail)
      if (!result.success) return
      const location = result.data
      const fraction = Math.min(1, Math.max(0, location.fraction))
      setProgress(fraction)
      setCfi(location.cfi)
      setLabel(location.tocItem?.label ?? '')
      callback.current?.({
        id: book.id,
        locator: { kind: 'epub', cfi: location.cfi },
        progress: fraction,
      })
    }
    element.addEventListener('load', onLoad)
    element.addEventListener('relocate', relocate)
    element.addEventListener('external-link', (event) => event.preventDefault())
    host.addEventListener('keydown', onKey)
    theme.addEventListener('change', applyStyles)
    void element
      .open(bookUrl(book.id))
      .then(async () => {
        if (cancelled) return
        setToc(element.book.toc ?? [])
        element.renderer.setAttribute('max-column-count', '1')
        element.renderer.setAttribute('max-inline-size', '760px')
        element.renderer.setAttribute('gap', '7%')
        applyStyles()
        await element.init({
          lastLocation: book.locator?.kind === 'epub' ? book.locator.cfi : undefined,
          showTextStart: true,
        })
        if (!cancelled) {
          setReady(true)
          host.focus({ preventScroll: true })
        }
      })
      .catch((error) => {
        if (!cancelled) setError(String(error))
      })
    return () => {
      cancelled = true
      host.removeEventListener('keydown', onKey)
      theme.removeEventListener('change', applyStyles)
      element.removeEventListener('load', onLoad)
      element.removeEventListener('relocate', relocate)
      element.close()
      element.book?.destroy?.()
      element.remove()
      view.current = null
    }
  }, [book.id, book.locator])
  const navigate = (target: string | 'next' | 'prev'): void => {
    const element = view.current
    if (!element || !ready || navigationBusy.current) return
    navigationBusy.current = true
    setNavigating(true)
    void (target === 'next' || target === 'prev' ? element[target]() : element.goTo(target))
      .catch((error) => setError(String(error)))
      .finally(() => {
        navigationBusy.current = false
        setNavigating(false)
      })
  }
  return (
    <>
      <div className="epub-reader">
        <div className="reader-toolbar">
          <span>{label || 'Lectura'}</span>
          <span aria-label="Progreso de lectura">{Math.round(progress * 100)}% leído</span>
        </div>
        {error && (
          <p className="reader-error" role="alert">
            No se pudo abrir el EPUB. {error}
          </p>
        )}
        {!ready && !error && <p className="loading epub-loading">Abriendo el libro…</p>}
        <div
          className="epub-content"
          ref={container}
          tabIndex={0}
          aria-label="Lectura del EPUB"
          data-cfi={cfi}
        />
        <div className="epub-navigation">
          <Button variant="ghost" disabled={!ready || navigating} onClick={() => navigate('prev')}>
            <ChevronLeft size={17} /> Anterior
          </Button>
          <span>{label}</span>
          <Button variant="ghost" disabled={!ready || navigating} onClick={() => navigate('next')}>
            Siguiente <ChevronRight size={17} />
          </Button>
        </div>
      </div>
      {panel && (
        <aside className="side-panel">
          <h2>{toc.length ? 'Contenido' : 'Notas'}</h2>
          {toc.length ? (
            <nav aria-label="Tabla de contenidos">
              <Toc items={toc} onNavigate={navigate} disabled={navigating} />
            </nav>
          ) : (
            <p>
              Este libro no tiene tabla de contenidos.
              <br />
              Tus notas tendrán su lugar aquí.
            </p>
          )}
        </aside>
      )}
    </>
  )
}
function Toc({
  items,
  onNavigate,
  disabled,
}: {
  items: TocItem[]
  onNavigate: (href: string) => void
  disabled: boolean
}) {
  return (
    <ul className="toc-list">
      {items.map((item, index) => (
        <li key={`${item.href}-${index}`}>
          <button disabled={disabled} onClick={() => onNavigate(item.href)}>
            {item.label}
          </button>
          {item.subitems?.length ? (
            <Toc items={item.subitems} onNavigate={onNavigate} disabled={disabled} />
          ) : null}
        </li>
      ))}
    </ul>
  )
}

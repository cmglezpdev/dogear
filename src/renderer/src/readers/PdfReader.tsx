import { plainText } from '@shared/markdown'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  getDocument,
  GlobalWorkerOptions,
  TextLayer,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Maximize,
  StickyNote,
  PenLine,
  Eraser,
  Undo2,
} from 'lucide-react'
import { bookUrl, type Book, type PageVisit, type ReadingProgress } from '@shared/contracts'
import { useDwell } from './dwell'
import {
  useAnnotations,
  AnnotationPopover,
  colorValues,
  colors,
  colorNames,
  type PopoverSelection,
} from './annotations'
import { PdfInk, type InkTool } from './PdfInk'
import { NotesPanel } from './NotesPanel'
import type { Annotation, AnnotationColor } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

GlobalWorkerOptions.workerSrc = workerUrl
const GAP = 24

interface Props {
  book: Book
  panel: boolean
  onProgress?: (progress: ReadingProgress) => void
  onVisit?: (visit: PageVisit) => void
}

export function PdfReader({ book, panel, onProgress, onVisit }: Props) {
  const marks = useAnnotations(book.id)

  // Tool, ink and selection state
  const [tool, setTool] = useState<InkTool>('read')
  const [inkColor, setInkColor] = useState<AnnotationColor>('blue')
  const [undo, setUndo] = useState<string[]>([])
  const [flash, setFlash] = useState('')
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  const [selection, setSelection] = useState<PopoverSelection | null>(null)

  const closeSelection = (): void => {
    setSelection(null)
    window.getSelection()?.removeAllRanges()
  }

  const selectText = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (tool !== 'read') return

    const selected = window.getSelection()

    if (!selected || selected.isCollapsed || !selected.rangeCount) return

    const range = selected.getRangeAt(0)
    const start = range.startContainer.parentElement?.closest<HTMLElement>('[data-page]')
    const end = range.endContainer.parentElement?.closest<HTMLElement>('[data-page]')

    if (!start || start !== end) return

    const bounds = start.getBoundingClientRect()

    const rects = Array.from(range.getClientRects())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => {
        const x = Math.max(0, (rect.left - bounds.left) / bounds.width)
        const y = Math.max(0, (rect.top - bounds.top) / bounds.height)

        return {
          x,
          y,
          width: Math.min(1 - x, rect.width / bounds.width),
          height: Math.min(1 - y, rect.height / bounds.height),
        }
      })
      .filter((rect) => rect.width > 0 && rect.height > 0)

    if (!selected.toString().trim() || !rects.length) return

    setSelection({
      x: event.clientX,
      y: event.clientY + 12,
      value: {
        book_id: book.id,
        locator: { kind: 'pdf', page: Number(start.dataset.page) },
        color: 'yellow',
        body: '',
        mark: { type: 'highlight', quote: selected.toString().trim(), rects },
      },
    })
  }

  // Document, layout and scroll state
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [base, setBase] = useState({ width: 612, height: 792 })
  const [sizes, setSizes] = useState<Record<number, { width: number; height: number }>>({})
  const [error, setError] = useState('')
  const viewport = useRef<HTMLDivElement>(null)
  const [bounds, setBounds] = useState({ width: 900, height: 700 })
  const [scrollTop, setScrollTop] = useState(0)

  const initialPage = book.locator?.kind === 'pdf' ? book.locator.page : 1
  const [page, setPage] = useState(initialPage)
  const pageRef = useRef(initialPage)
  const [pageInput, setPageInput] = useState(String(initialPage))
  const [zoom, setZoom] = useState<number | 'fit'>('fit')

  const progressCallback = useRef(onProgress)

  progressCallback.current = onProgress

  // Load the document
  useEffect(() => {
    const task = getDocument({
      url: bookUrl(book.id),
      cMapUrl: new URL('pdfjs/cmaps/', window.location.href).href,
      cMapPacked: true,
      standardFontDataUrl: new URL('pdfjs/standard_fonts/', window.location.href).href,
      wasmUrl: new URL('pdfjs/wasm/', window.location.href).href,
    })

    let cancelled = false

    void task.promise
      .then(async (doc) => {
        const first = await doc.getPage(1)
        const size = first.getViewport({ scale: 1 })

        if (!cancelled) {
          setBase({ width: size.width, height: size.height })
          setPdf(doc)
        }
      })
      .catch((error) => {
        if (!cancelled) setError(String(error))
      })

    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [book.id])

  // Track viewport size
  useLayoutEffect(() => {
    const element = viewport.current

    if (!element) return

    const observer = new ResizeObserver(([entry]) =>
      setBounds({ width: entry.contentRect.width, height: entry.contentRect.height }),
    )

    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  // Layout and navigation
  const scale =
    zoom === 'fit' ? Math.max(0.2, Math.min(1100, bounds.width - 64) / base.width) : zoom

  const layout = useMemo(() => {
    let offset = GAP

    return Array.from({ length: pdf?.numPages ?? 0 }, (_, index) => {
      const size = sizes[index + 1] ?? base

      const item = {
        page: index + 1,
        top: offset,
        width: size.width * scale,
        height: size.height * scale,
      }

      offset += item.height + GAP

      return item
    })
  }, [pdf, base, sizes, scale])

  const goToPage = useCallback(
    (value: number) => {
      const target = layout[Math.max(1, Math.min(layout.length, value)) - 1]

      if (target && viewport.current) {
        viewport.current.scrollTop = target.top - GAP
        setScrollTop(target.top - GAP)
      }
    },
    [layout],
  )

  const previousLayout = useRef<{ pdf: PDFDocumentProxy | null; scale: number } | null>(null)

  useLayoutEffect(() => {
    if (previousLayout.current?.pdf === pdf && previousLayout.current.scale === scale) return

    previousLayout.current = { pdf, scale }
    goToPage(pageRef.current)
  }, [pdf, scale, goToPage])

  const measure = useCallback((number: number, width: number, height: number) => {
    setSizes((previous) =>
      previous[number]?.width === width && previous[number]?.height === height
        ? previous
        : { ...previous, [number]: { width, height } },
    )
  }, [])

  // Progress and reading visits
  useEffect(() => {
    if (!pdf) return

    const current =
      layout.find((item) => item.top + item.height > scrollTop + GAP + 1)?.page ?? pdf.numPages

    pageRef.current = current
    setPage(current)
    setPageInput(String(current))

    progressCallback.current?.({
      id: book.id,
      locator: { kind: 'pdf', page: current },
      progress: pdf.numPages === 1 ? 1 : (current - 1) / (pdf.numPages - 1),
      totalPages: pdf.numPages,
    })
  }, [pdf, layout, scrollTop, book.id])

  useDwell(pdf ? page : null, (number) => onVisit?.({ book_id: book.id, page: number }))

  // Focus the viewport once the document is ready
  useEffect(() => {
    if (pdf) viewport.current?.focus({ preventScroll: true })
  }, [pdf])

  // Visible pages and handlers
  const visible = layout.filter(
    (item) =>
      item.top + item.height >= scrollTop - bounds.height &&
      item.top <= scrollTop + bounds.height * 2,
  )

  const totalHeight = layout.length
    ? layout[layout.length - 1].top + layout[layout.length - 1].height + GAP
    : 0

  const changeZoom = (direction: number): void =>
    setZoom(Math.max(0.25, Math.min(3, Math.round((scale + direction * 0.15) * 100) / 100)))

  const jumpToAnnotation = (item: Annotation): void => {
    if (item.locator.kind !== 'pdf') return

    setSelection(null)
    const target = layout[item.locator.page - 1]

    const y =
      item.mark.type === 'highlight' && 'rects' in item.mark
        ? item.mark.rects[0].y
        : item.mark.type === 'note' && 'point' in item.mark
          ? (item.mark.point?.y ?? 0)
          : item.mark.type === 'ink'
            ? item.mark.strokes[0].points[0].y
            : 0

    if (target && viewport.current) {
      const top = Math.max(target.top - GAP, target.top + target.height * y - bounds.height / 3)

      viewport.current.scrollTop = top
      setScrollTop(top)
    }

    clearTimeout(flashTimer.current)
    setFlash(item.id)
    flashTimer.current = setTimeout(() => setFlash(''), 1600)
  }

  return (
    <>
      <div className="reader-area">
        <div
          className="pdf-reader"
          onKeyDown={(event) => {
            if (
              event.target instanceof HTMLInputElement ||
              event.target instanceof HTMLButtonElement ||
              event.target instanceof HTMLTextAreaElement ||
              (event.target instanceof HTMLElement && event.target.isContentEditable)
            )
              return

            if (event.key === 'Escape') {
              setTool('read')
              closeSelection()
            }

            if (['ArrowRight', 'PageDown'].includes(event.key)) {
              event.preventDefault()
              goToPage(page + 1)
            }

            if (['ArrowLeft', 'PageUp'].includes(event.key)) {
              event.preventDefault()
              goToPage(page - 1)
            }

            if (event.key === 'Home') {
              event.preventDefault()
              goToPage(1)
            }

            if (event.key === 'End') {
              event.preventDefault()
              goToPage(layout.length)
            }

            if (event.key === '+' || event.key === '=') changeZoom(1)
            if (event.key === '-') changeZoom(-1)
          }}
        >
          {/* Toolbar */}
          <div className="reader-toolbar">
            {/* Page navigation */}
            <div className="flex shrink-0 items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Página anterior"
                    disabled={page <= 1}
                    onClick={() => goToPage(page - 1)}
                  >
                    <ChevronLeft size={17} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Página anterior</TooltipContent>
              </Tooltip>

              <form
                className="flex items-center gap-[5px]"
                onSubmit={(event) => {
                  event.preventDefault()
                  const value = Number(pageInput)

                  if (Number.isInteger(value)) goToPage(value)
                }}
              >
                <Label className="flex items-center text-xs font-normal">
                  Página{' '}
                  <Input
                    className="ml-2 h-7 w-12 text-center text-xs"
                    aria-label="Ir a la página"
                    type="number"
                    min={1}
                    max={pdf?.numPages ?? 1}
                    value={pageInput}
                    onChange={(event) => setPageInput(event.target.value)}
                  />
                </Label>
                <span> / {pdf?.numPages ?? '…'}</span>
              </form>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Página siguiente"
                    disabled={!pdf || page >= pdf.numPages}
                    onClick={() => goToPage(page + 1)}
                  >
                    <ChevronRight size={17} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Página siguiente</TooltipContent>
              </Tooltip>
            </div>

            <Separator orientation="vertical" className="data-[orientation=vertical]:h-6" />

            {/* Annotation tools */}
            <div className="mark-tools flex shrink-0 items-center gap-1">
              <ToggleGroup
                type="single"
                value={tool === 'read' ? '' : tool}
                onValueChange={(value) => {
                  closeSelection()
                  if (value === '' || value === 'note' || value === 'pen' || value === 'eraser')
                    setTool(value || 'read')
                }}
              >
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ToggleGroupItem value="note" aria-label="Nota adhesiva">
                      <StickyNote size={16} />
                      <span className="tool-label">Nota adhesiva</span>
                    </ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>Colocar una nota en la página</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ToggleGroupItem value="pen" aria-label="Lápiz">
                      <PenLine size={16} />
                      <span className="tool-label">Lápiz</span>
                    </ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>Dibujar a mano</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ToggleGroupItem value="eraser" aria-label="Borrador">
                      <Eraser size={16} />
                      <span className="tool-label">Borrador</span>
                    </ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>Borrar trazos completos</TooltipContent>
                </Tooltip>
              </ToggleGroup>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Deshacer último trazo"
                    disabled={!undo.some((id) => marks.annotations.some((item) => item.id === id))}
                    onClick={() => {
                      const id = [...undo]
                        .reverse()
                        .find((id) => marks.annotations.some((item) => item.id === id))

                      const item = marks.annotations.find((item) => item.id === id)

                      if (item)
                        void marks.remove(item).then((removed) => {
                          if (removed) setUndo((ids) => ids.filter((id) => id !== item.id))
                        })
                    }}
                  >
                    <Undo2 size={16} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Deshacer último trazo</TooltipContent>
              </Tooltip>
            </div>

            {tool === 'pen' && (
              <Select
                value={inkColor}
                onValueChange={(value) => {
                  const color = colors.find((color) => color === value)

                  if (color) setInkColor(color)
                }}
              >
                <SelectTrigger aria-label="Color de tinta" className="max-w-[210px] text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {colors.map((color) => (
                    <SelectItem key={color} value={color}>
                      <span
                        className="size-3 shrink-0 rounded-full"
                        style={{ background: colorValues[color] }}
                      />
                      {colorNames[color]}: {marks.labels[color]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Separator orientation="vertical" className="data-[orientation=vertical]:h-6" />

            {/* Zoom */}
            <div className="flex shrink-0 items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Reducir zoom"
                    onClick={() => changeZoom(-1)}
                  >
                    <Minus size={16} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Reducir zoom</TooltipContent>
              </Tooltip>

              <span className="w-11 text-center text-[11px]">{Math.round(scale * 100)}%</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Aumentar zoom"
                    onClick={() => changeZoom(1)}
                  >
                    <Plus size={16} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Aumentar zoom</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    aria-label="Ajustar al ancho"
                    onClick={() => setZoom('fit')}
                  >
                    <Maximize size={15} />
                    <span>Ajustar</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Ajustar al ancho</TooltipContent>
              </Tooltip>
            </div>
          </div>

          {/* Messages and annotation popover */}
          {marks.error && (
            <Alert variant="destructive" className="m-4 w-auto">
              <AlertDescription>{marks.error}</AlertDescription>
            </Alert>
          )}

          {selection && (
            <AnnotationPopover
              key={'id' in selection.value ? selection.value.id : JSON.stringify(selection.value)}
              selection={selection}
              store={marks}
              onClose={closeSelection}
            />
          )}

          {error && (
            <Alert variant="destructive" className="m-4 w-auto">
              <AlertDescription>No se pudo abrir el PDF. {error}</AlertDescription>
            </Alert>
          )}

          {/* Scrolling page list */}
          <div
            className="pdf-scroll"
            ref={viewport}
            tabIndex={0}
            aria-label="Lectura del PDF"
            data-current-page={page}
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            {!pdf && !error && (
              <p className="flex items-center justify-center gap-2 p-12 text-muted-foreground">
                <Spinner aria-hidden="true" />
                Abriendo el libro…
              </p>
            )}

            <div
              className="pdf-pages"
              onMouseUp={selectText}
              style={{
                height: totalHeight,
                width: Math.max(bounds.width, ...visible.map((item) => item.width + 64)),
              }}
            >
              {pdf &&
                visible.map((item) => (
                  <div
                    key={item.page}
                    className="pdf-position"
                    style={{ top: item.top, width: item.width, height: item.height }}
                    onClick={(event) => {
                      if (tool !== 'read' || window.getSelection()?.toString().trim()) return

                      const box = event.currentTarget.getBoundingClientRect()
                      const x = (event.clientX - box.left) / box.width
                      const y = (event.clientY - box.top) / box.height

                      const annotation = marks.annotations.find(
                        (mark) =>
                          mark.locator.kind === 'pdf' &&
                          mark.locator.page === item.page &&
                          mark.mark.type === 'highlight' &&
                          'rects' in mark.mark &&
                          mark.mark.rects.some(
                            (rect) =>
                              x >= rect.x &&
                              x <= rect.x + rect.width &&
                              y >= rect.y &&
                              y <= rect.y + rect.height,
                          ),
                      )

                      if (annotation)
                        setSelection({ value: annotation, x: event.clientX, y: event.clientY + 12 })
                      else setSelection(null)
                    }}
                  >
                    {/* Highlights */}
                    <div className="pdf-highlights" aria-hidden="true">
                      {marks.annotations
                        .filter(
                          (mark) => mark.locator.kind === 'pdf' && mark.locator.page === item.page,
                        )
                        .map(
                          (annotation) =>
                            annotation.mark.type === 'highlight' &&
                            'rects' in annotation.mark &&
                            annotation.mark.rects.map((rect, index) => (
                              <div
                                key={`${annotation.id}-${index}`}
                                data-annotation-id={annotation.id}
                                className={`pdf-highlight ${flash === annotation.id ? 'mark-flash' : ''}`}
                                style={{
                                  left: `${rect.x * 100}%`,
                                  top: `${rect.y * 100}%`,
                                  width: `${rect.width * 100}%`,
                                  height: `${rect.height * 100}%`,
                                  background: colorValues[annotation.color],
                                }}
                              />
                            )),
                        )}
                    </div>

                    {/* Sticky notes */}
                    {marks.annotations
                      .filter(
                        (annotation) =>
                          annotation.locator.kind === 'pdf' &&
                          annotation.locator.page === item.page &&
                          annotation.mark.type === 'note',
                      )
                      .map((annotation) => (
                        <Tooltip key={annotation.id}>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className={`pdf-note-marker ${flash === annotation.id ? 'mark-flash' : ''}`}
                              aria-label={`Abrir nota adhesiva: ${plainText(annotation.body) || 'Sin comentario'}`}
                              style={{
                                left: `${annotation.mark.type === 'note' && 'point' in annotation.mark ? (annotation.mark.point?.x ?? 0.94) * 100 : 94}%`,
                                top: `${annotation.mark.type === 'note' && 'point' in annotation.mark ? (annotation.mark.point?.y ?? 0.04) * 100 : 4}%`,
                                background: colorValues[annotation.color],
                              }}
                              onClick={(event) => {
                                event.stopPropagation()

                                setSelection({
                                  value: annotation,
                                  x: event.clientX,
                                  y: event.clientY + 12,
                                })
                              }}
                            >
                              <StickyNote size={17} />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            {plainText(annotation.body) || 'Nota adhesiva'}
                          </TooltipContent>
                        </Tooltip>
                      ))}

                    {tool === 'note' && (
                      <div
                        className="pdf-note-target"
                        aria-label="Colocar nota adhesiva"
                        onClick={(event) => {
                          event.stopPropagation()
                          const bounds = event.currentTarget.getBoundingClientRect()

                          setSelection({
                            x: event.clientX,
                            y: event.clientY + 12,
                            value: {
                              book_id: book.id,
                              locator: { kind: 'pdf', page: item.page },
                              color: 'yellow',
                              body: '',
                              mark: {
                                type: 'note',
                                point: {
                                  x: (event.clientX - bounds.left) / bounds.width,
                                  y: (event.clientY - bounds.top) / bounds.height,
                                },
                              },
                            },
                          })

                          setTool('read')
                        }}
                      />
                    )}

                    {/* Ink */}
                    <PdfInk
                      width={item.width}
                      height={item.height}
                      tool={tool}
                      color={inkColor}
                      flash={flash}
                      annotations={marks.annotations.filter(
                        (annotation) =>
                          annotation.locator.kind === 'pdf' &&
                          annotation.locator.page === item.page,
                      )}
                      onStroke={(stroke) => {
                        void marks
                          .create({
                            book_id: book.id,
                            locator: { kind: 'pdf', page: item.page },
                            color: inkColor,
                            body: '',
                            mark: { type: 'ink', strokes: [stroke] },
                          })
                          .then((saved) => {
                            if (saved) setUndo((ids) => [...ids, saved.id])
                          })
                      }}
                      onErase={async (annotation, strokes) => {
                        if (!strokes.length) await marks.remove(annotation)
                        else if (annotation.locator.kind === 'pdf')
                          await marks.update({
                            ...annotation,
                            locator: annotation.locator,
                            mark: { type: 'ink', strokes },
                          })
                      }}
                    />

                    {/* Page canvas and text layer */}
                    <PdfPage
                      pdf={pdf}
                      number={item.page}
                      scale={scale}
                      onSize={measure}
                      onError={setError}
                    />
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>

      {/* Notes panel */}
      {panel && <NotesPanel store={marks} onJump={jumpToAnnotation} />}
    </>
  )
}

function PdfPage({
  pdf,
  number,
  scale,
  onSize,
  onError,
}: {
  pdf: PDFDocumentProxy
  number: number
  scale: number
  onSize: (page: number, width: number, height: number) => void
  onError: (error: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)

  // Render canvas and text layer
  useEffect(() => {
    let cancelled = false
    let render: RenderTask | undefined
    let layer: TextLayer | undefined

    const element = canvas.current
    const container = text.current

    if (!element || !container) return

    void pdf
      .getPage(number)
      .then(async (page) => {
        if (cancelled) return

        const original = page.getViewport({ scale: 1 })

        onSize(number, original.width, original.height)

        const view = page.getViewport({ scale })
        const ratio = Math.min(window.devicePixelRatio || 1, 2)

        element.width = Math.floor(view.width * ratio)
        element.height = Math.floor(view.height * ratio)
        element.style.width = `${view.width}px`
        element.style.height = `${view.height}px`

        container.replaceChildren()
        container.style.setProperty('--total-scale-factor', String(scale))

        layer = new TextLayer({
          textContentSource: page.streamTextContent(),
          container,
          viewport: view,
        })

        render = page.render({
          canvas: element,
          viewport: view,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        })

        await Promise.all([render.promise, layer.render()])
        if (!cancelled) element.dataset.rendered = 'true'
      })
      .catch((error) => {
        if (!cancelled) onError(String(error))
      })

    return () => {
      cancelled = true
      render?.cancel()
      layer?.cancel()
      container.replaceChildren()
    }
  }, [pdf, number, scale, onSize, onError])

  return (
    <div className="pdf-page" aria-label={`Página ${number}`} data-page={number}>
      <canvas ref={canvas} />
      <div className="textLayer" ref={text} />
    </div>
  )
}

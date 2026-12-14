import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { flushSync } from 'react-dom'
import { TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist'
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
import type { Book, PageVisit, ReadingProgress, ReadingTheme } from '@shared/contracts'
import { colorValues } from '@shared/annotationLook'
import { openPdf } from './pdf'
import { useDwell } from './dwell'
import { hexToRgb, highlightStyle, pdfPageColors, type ReadingAdjust } from './themes'
import { recolourPage } from './pdfRecolour'
import { zoomScroll, type ZoomOrigin } from './pdfZoom'
import { useReadingTheme } from './useReadingTheme'
import {
  useAnnotations,
  AnnotationPopover,
  ColorChoices,
  type PopoverSelection,
  type Translation,
} from './annotations'
import { PdfInk, type InkTool } from './PdfInk'
import { PdfNoteMarker } from './PdfNoteMarker'
import { hitsStroke } from './inkGeometry'
import { NotesPanel, type ReaderPanel } from './NotesPanel'
import type { Annotation, AnnotationColor } from '@shared/contracts'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

const GAP = 24

interface Props {
  book: Book
  panel: ReaderPanel | null
  theme: ReadingTheme
  // Manual contrast and brightness. A PDF takes them when a slider is released, not while it
  // drags, because every change draws each mounted page again.
  adjust: ReadingAdjust
  translation: Translation
  onProgress?: (progress: ReadingProgress) => void
  onVisit?: (visit: PageVisit) => void
}

export function PdfReader({ book, panel, theme, adjust, translation, onProgress, onVisit }: Props) {
  const marks = useAnnotations(book.id)
  const resolvedTheme = useReadingTheme(theme)
  const pageColors = pdfPageColors(resolvedTheme, adjust)
  const highlight = highlightStyle(resolvedTheme)

  // Tool, ink and selection state
  const [tool, setTool] = useState<InkTool>('read')
  const [inkColor, setInkColor] = useState<AnnotationColor>('blue')
  const [undo, setUndo] = useState<string[]>([])
  const [flash, setFlash] = useState('')
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  const [selection, setSelection] = useState<PopoverSelection | null>(null)

  const selectedInk =
    selection && 'id' in selection.value && selection.value.mark.type === 'ink'
      ? selection.value
      : null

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
    const task = openPdf(book.id)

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

    // Measure before the first paint. The observer reports after it, and a book that loads first
    // would render at the wrong zoom and then rebuild its text layer, dropping a selection.
    setBounds({ width: element.clientWidth, height: element.clientHeight })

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

  const pagesWidth = Math.max(bounds.width, ...layout.map((item) => item.width + 64))
  const zoomOrigin = useRef<ZoomOrigin | null>(null)
  const [drawnScale, setDrawnScale] = useState(scale)

  useEffect(() => {
    const timeout = setTimeout(() => setDrawnScale(scale), 150)

    return () => clearTimeout(timeout)
  }, [scale])

  const previousLayout = useRef<{ pdf: PDFDocumentProxy | null; scale: number } | null>(null)

  useLayoutEffect(() => {
    if (previousLayout.current?.pdf === pdf && previousLayout.current.scale === scale) return

    // Start a new document at its measured fit scale, without a second initial text layer.
    if (previousLayout.current?.pdf !== pdf) setDrawnScale(scale)

    previousLayout.current = { pdf, scale }
    const element = viewport.current
    const origin = zoomOrigin.current

    zoomOrigin.current = null

    if (origin && element) {
      const position = zoomScroll(origin, layout, pagesWidth)

      if (position) {
        element.scrollLeft = position.left
        element.scrollTop = position.top
        setScrollTop(element.scrollTop)
      }
    } else goToPage(pageRef.current)
  }, [pdf, scale, goToPage, layout, pagesWidth])

  useEffect(() => {
    const element = viewport.current

    if (!element) return

    const wheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return

      event.preventDefault()
      const next = Math.max(
        0.25,
        Math.min(3, scale * Math.exp(-Math.max(-30, Math.min(30, event.deltaY)) * 0.005)),
      )

      if (next === scale) return

      const box = element.getBoundingClientRect()

      zoomOrigin.current = {
        layout,
        width: pagesWidth,
        scrollLeft: element.scrollLeft,
        scrollTop: element.scrollTop,
        pointer: { x: event.clientX - box.left, y: event.clientY - box.top },
      }

      // Commit the layout and anchor together before another wheel event can read them.
      flushSync(() => setZoom(next))
    }

    element.addEventListener('wheel', wheel, { passive: false })

    return () => element.removeEventListener('wheel', wheel)
  }, [layout, pagesWidth, scale])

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

  const changeZoom = useCallback(
    (direction: number): void =>
      setZoom(Math.max(0.25, Math.min(3, Math.round((scale + direction * 0.15) * 100) / 100))),
    [scale],
  )

  useEffect(() => {
    const keydown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey)) return
      if (!['=', '+', '-', '0'].includes(event.key)) return

      event.preventDefault()
      if (event.key === '0') setZoom('fit')
      else changeZoom(event.key === '-' ? -1 : 1)
    }

    window.addEventListener('keydown', keydown, { capture: true })

    return () => window.removeEventListener('keydown', keydown, { capture: true })
  }, [changeZoom])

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

  const inkAt = (number: number, x: number, y: number, width: number, height: number) =>
    marks.annotations.findLast(
      (annotation) =>
        annotation.locator.kind === 'pdf' &&
        annotation.locator.page === number &&
        annotation.mark.type === 'ink' &&
        annotation.mark.strokes.some((stroke) => hitsStroke(stroke, { x, y }, width, height, 6)),
    )

  return (
    <>
      <div className="reader-area">
        <div
          className="pdf-reader"
          data-tool={tool}
          onKeyDown={(event) => {
            if (event.defaultPrevented) return

            if (
              event.target instanceof HTMLInputElement ||
              event.target instanceof HTMLButtonElement ||
              event.target instanceof HTMLTextAreaElement ||
              (event.target instanceof HTMLElement && event.target.isContentEditable)
            )
              return

            if (selectedInk && (event.key === 'Delete' || event.key === 'Backspace')) {
              event.preventDefault()

              void marks.remove(selectedInk).then((removed) => {
                if (removed) closeSelection()
              })
            }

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

            if (['+', '=', '-'].includes(event.key)) {
              event.preventDefault()
              changeZoom(event.key === '-' ? -1 : 1)
            }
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
                    aria-label="Previous page"
                    disabled={page <= 1}
                    onClick={() => goToPage(page - 1)}
                  >
                    <ChevronLeft size={17} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Previous page</TooltipContent>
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
                  Page{' '}
                  <Input
                    className="ml-2 h-7 w-12 text-center text-xs"
                    aria-label="Go to page"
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
                    aria-label="Next page"
                    disabled={!pdf || page >= pdf.numPages}
                    onClick={() => goToPage(page + 1)}
                  >
                    <ChevronRight size={17} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Next page</TooltipContent>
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
                    <ToggleGroupItem value="note" aria-label="Sticky note">
                      <StickyNote size={16} />
                      <span className="tool-label">Sticky note</span>
                    </ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>Place a note on the page</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ToggleGroupItem value="pen" aria-label="Pen">
                      <PenLine size={16} />
                      <span className="tool-label">Pen</span>
                    </ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>Draw freehand</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <ToggleGroupItem value="eraser" aria-label="Eraser">
                      <Eraser size={16} />
                      <span className="tool-label">Eraser</span>
                    </ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>Erase whole strokes</TooltipContent>
                </Tooltip>
              </ToggleGroup>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Undo last stroke"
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
                <TooltipContent>Undo last stroke</TooltipContent>
              </Tooltip>
            </div>

            {tool === 'pen' && (
              <ColorChoices label="Ink color" value={inkColor} onChange={setInkColor} />
            )}

            <Separator orientation="vertical" className="data-[orientation=vertical]:h-6" />

            {/* Zoom */}
            <div className="flex shrink-0 items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Zoom out"
                    onClick={() => changeZoom(-1)}
                  >
                    <Minus size={16} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Zoom out</TooltipContent>
              </Tooltip>

              <span className="w-11 text-center text-[11px]">{Math.round(scale * 100)}%</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Zoom in"
                    onClick={() => changeZoom(1)}
                  >
                    <Plus size={16} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Zoom in</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" aria-label="Fit to width" onClick={() => setZoom('fit')}>
                    <Maximize size={15} />
                    <span>Fit</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Fit to width</TooltipContent>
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
              translation={translation}
              onClose={closeSelection}
            />
          )}

          {error && (
            <Alert variant="destructive" className="m-4 w-auto">
              <AlertDescription>Could not open the PDF. {error}</AlertDescription>
            </Alert>
          )}

          {/* Scrolling page list */}
          <div
            className="pdf-scroll"
            ref={viewport}
            tabIndex={0}
            aria-label="PDF reader"
            data-current-page={page}
            style={
              {
                '--page-background': pageColors?.background,
                '--highlight-opacity': highlight.opacity,
                '--highlight-blend': highlight.blend,
              } as CSSProperties
            }
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            {!pdf && !error && (
              <p className="flex items-center justify-center gap-2 p-12 text-muted-foreground">
                <Spinner aria-hidden="true" />
                Opening book…
              </p>
            )}

            <div
              className="pdf-pages"
              onMouseUp={selectText}
              style={{
                height: totalHeight,
                width: pagesWidth,
              }}
            >
              {pdf &&
                visible.map((item) => (
                  <div
                    key={item.page}
                    className="pdf-position"
                    style={{ top: item.top, width: item.width, height: item.height }}
                    onPointerMove={(event) => {
                      if (tool !== 'read' || event.buttons) return

                      const box = event.currentTarget.getBoundingClientRect()

                      const hovering = !!inkAt(
                        item.page,
                        event.clientX - box.left,
                        event.clientY - box.top,
                        box.width,
                        box.height,
                      )

                      if (event.currentTarget.hasAttribute('data-ink-hover') !== hovering)
                        event.currentTarget.toggleAttribute('data-ink-hover', hovering)
                    }}
                    onPointerLeave={(event) =>
                      event.currentTarget.removeAttribute('data-ink-hover')
                    }
                    onClick={(event) => {
                      if (tool !== 'read' || window.getSelection()?.toString().trim()) return

                      const box = event.currentTarget.getBoundingClientRect()
                      const x = (event.clientX - box.left) / box.width
                      const y = (event.clientY - box.top) / box.height

                      const ink = inkAt(
                        item.page,
                        event.clientX - box.left,
                        event.clientY - box.top,
                        box.width,
                        box.height,
                      )

                      const annotation =
                        ink ??
                        marks.annotations.find(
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

                      if (ink) viewport.current?.focus({ preventScroll: true })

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
                        <PdfNoteMarker
                          key={annotation.id}
                          annotation={annotation}
                          flash={flash}
                          onOpen={setSelection}
                          onDragStart={closeSelection}
                          onMove={marks.update}
                        />
                      ))}

                    {tool === 'note' && (
                      <div
                        className="pdf-note-target"
                        aria-label="Place sticky note"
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
                      selected={selectedInk?.id}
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
                      scale={drawnScale}
                      liveScale={scale}
                      background={pageColors?.background}
                      foreground={pageColors?.foreground}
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
      {panel && <NotesPanel {...panel} store={marks} onJump={jumpToAnnotation} />}
    </>
  )
}

function PdfPage({
  pdf,
  number,
  scale,
  liveScale,
  background,
  foreground,
  onSize,
  onError,
}: {
  pdf: PDFDocumentProxy
  number: number
  scale: number
  liveScale: number
  // The reading theme's page colours. Both are unset for a page drawn as the PDF made it.
  background?: string
  foreground?: string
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

    // The page is drawn again for a new scale or theme, so the last drawing no longer counts.
    delete element.dataset.rendered

    void pdf
      .getPage(number)
      .then(async (page) => {
        if (cancelled) return

        const original = page.getViewport({ scale: 1 })

        onSize(number, original.width, original.height)

        const view = page.getViewport({ scale })
        const ratio = Math.min(window.devicePixelRatio || 1, 2)

        const nextText = document.createElement('div')

        nextText.className = 'textLayer'
        nextText.style.setProperty('--total-scale-factor', String(scale))
        nextText.style.setProperty('--drawn-scale', String(scale))

        layer = new TextLayer({
          textContentSource: page.streamTextContent(),
          container: nextText,
          viewport: view,
        })

        // PDF.js positions text in percentages. Keep that box at the drawn size while it scales.
        nextText.style.width = `${view.width}px`
        nextText.style.height = `${view.height}px`

        // Keep the previous drawing and text visible until their replacements are ready.
        const colors =
          background && foreground
            ? { background: hexToRgb(background), foreground: hexToRgb(foreground) }
            : null

        const target = document.createElement('canvas')

        target.width = Math.floor(view.width * ratio)
        target.height = Math.floor(view.height * ratio)

        render = page.render({
          canvas: target,
          viewport: view,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
          recordImages: colors !== null,
        })

        await Promise.all([render.promise, layer.render()])
        if (cancelled) return

        if (colors) {
          const image = target.getContext('2d')?.getImageData(0, 0, target.width, target.height)

          if (!image) throw new Error('Could not read the rendered page.')

          recolourPage(image.data, image.width, image.height, colors, page.imageCoordinates ?? [])
          target.getContext('2d')?.putImageData(image, 0, 0)
        }

        element.width = target.width
        element.height = target.height
        element.getContext('2d')?.drawImage(target, 0, 0)
        container.replaceChildren(nextText)
        element.dataset.rendered = 'true'
      })
      .catch((error) => {
        if (!cancelled) onError(String(error))
      })

    return () => {
      cancelled = true
      render?.cancel()
      layer?.cancel()
    }
  }, [pdf, number, scale, background, foreground, onSize, onError])

  return (
    <div
      className="pdf-page"
      aria-label={`Page ${number}`}
      data-page={number}
      style={{ '--live-scale': liveScale } as CSSProperties}
    >
      <canvas ref={canvas} />
      <div ref={text} />
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { View, type TocItem } from 'foliate-js/view.js'
import { collapse } from 'foliate-js/epubcfi.js'
import { Overlayer, type Draw } from 'foliate-js/overlayer.js'
import {
  useAnnotations,
  AnnotationPopover,
  type PopoverSelection,
  type Translation,
} from './annotations'
import { z } from 'zod'
import { ChevronLeft, ChevronRight, StickyNote } from 'lucide-react'
import {
  bookUrl,
  type Book,
  type EpubTypography,
  type PageVisit,
  type ReadingProgress,
  type ReadingTheme,
} from '@shared/contracts'
import { colorValues } from '@shared/annotationLook'
import { useDwell } from './dwell'
import { columnWidths, epubCss } from './epubStyle'
import { adjustPalette, highlightStyle, readingThemes, type ReadingAdjust } from './themes'
import { useReadingTheme } from './useReadingTheme'
import { isTyping } from '@/settings/shortcuts'
import { NotesPanel, type ReaderPanel } from './NotesPanel'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'

const RelocationSchema = z.object({
  cfi: z.string().min(1),
  fraction: z.number(),
  tocItem: z.object({ label: z.string() }).nullish(),
  location: z
    .object({ current: z.number().int().min(0), total: z.number().int().positive() })
    .optional(),
})

const LoadSchema = z.object({
  doc: z.custom<Document>(
    (value) =>
      value !== null && typeof value === 'object' && 'nodeType' in value && value.nodeType === 9,
  ),
  index: z.number().int(),
})

const DrawSchema = z.object({
  annotation: z.object({
    value: z.string(),
    color: z.string().optional(),
    id: z.string().optional(),
    note: z.boolean().optional(),
  }),
  draw: z.custom<(draw: Draw, options: { color: string }) => void>(
    (value) => typeof value === 'function',
  ),
  range: z.custom<Range>(
    (value) =>
      value !== null &&
      typeof value === 'object' &&
      'getClientRects' in value &&
      typeof value.getClientRects === 'function',
  ),
})

// A collapsed range between elements has no client rects, so anchor to the node it points at.
function anchorRect(range: Range): DOMRect {
  const direct = range.getClientRects()[0]

  if (direct) return direct

  const { startContainer, startOffset } = range

  const node =
    startContainer.nodeType === Node.ELEMENT_NODE
      ? (startContainer.childNodes[startOffset] ?? startContainer)
      : startContainer

  const element = node instanceof Element ? node : node.parentElement

  return element?.getBoundingClientRect() ?? range.getBoundingClientRect()
}

interface Props {
  book: Book
  panel: ReaderPanel | null
  theme: ReadingTheme
  // Manual contrast and brightness, live while a slider drags.
  adjust: ReadingAdjust
  typography: EpubTypography
  translation: Translation
  onProgress?: (progress: ReadingProgress) => void
  onVisit?: (visit: PageVisit) => void
}

export function EpubReader({
  book,
  panel,
  theme,
  adjust,
  typography,
  translation,
  onProgress,
  onVisit,
}: Props) {
  // Annotations and selection
  const marks = useAnnotations(book.id)
  const [flash, setFlash] = useState('')
  const flashRef = useRef(flash)

  flashRef.current = flash

  const [chapters, setChapters] = useState<Record<string, string>>({})
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  const marksRef = useRef(marks)

  marksRef.current = marks

  const [selection, setSelection] = useState<PopoverSelection | null>(null)

  const closeSelection = (): void => {
    setSelection(null)
    for (const content of view.current?.renderer.getContents() ?? [])
      content.doc.getSelection()?.removeAllRanges()
  }

  // Reader state
  const container = useRef<HTMLDivElement>(null)
  const view = useRef<View | null>(null)
  const callback = useRef(onProgress)

  callback.current = onProgress

  const [toc, setToc] = useState<TocItem[]>([])
  const [label, setLabel] = useState('')
  const [progress, setProgress] = useState(book.progress)

  // Where the book opens. Later changes to `book`, such as edited details, must not open it again.
  const [start] = useState(book.locator)

  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [navigating, setNavigating] = useState(false)

  const navigationBusy = useRef(false)
  const [cfi, setCfi] = useState('')

  // Foliate's location index stands in for a page, so an EPUB page is approximate. Stored 1-based.
  const [locationPage, setLocationPage] = useState<number | null>(null)

  useDwell(locationPage, (page) => onVisit?.({ book_id: book.id, page }))

  // Theme and typography. The view is styled in place, so a change never reopens the book.
  const resolved = useReadingTheme(theme)
  const palette = adjustPalette(readingThemes[resolved], adjust)
  const highlight = highlightStyle(resolved)

  const style = {
    css: epubCss(palette, typography),
    column: columnWidths[typography.margins],
    highlight,
  }

  const styleRef = useRef(style)

  styleRef.current = style

  const applyStyle = useCallback((): void => {
    const element = view.current

    if (!element?.renderer) return

    const { css, column, highlight } = styleRef.current

    // Foliate lays the book out again on every write of this attribute, even an unchanged one.
    if (element.renderer.getAttribute('max-inline-size') !== column)
      element.renderer.setAttribute('max-inline-size', column)

    element.renderer.setStyles(css)

    // Foliate's overlayer reads these two variables, which inherit into its shadow tree.
    element.style.setProperty('--overlayer-highlight-opacity', String(highlight.opacity))
    element.style.setProperty('--overlayer-highlight-blend-mode', highlight.blend)
  }, [])

  useEffect(() => {
    if (ready) applyStyle()
  }, [ready, applyStyle, style.css, style.column])

  // Foliate view lifecycle
  useEffect(() => {
    const host = container.current

    if (!host) return

    const element = new View()

    view.current = element
    host.append(element)

    let cancelled = false

    // Keyboard navigation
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
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLButtonElement ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      )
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

    // Keys pressed in a section never leave its frame. Repeat them on the window, where the app
    // listens for shortcuts.
    const relayKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isTyping(event.target)) return
      if (!window.dispatchEvent(new KeyboardEvent('keydown', event))) event.preventDefault()
    }

    // Text selection
    const onLoad = (event: Event): void => {
      if (!(event instanceof CustomEvent)) return

      const result = LoadSchema.safeParse(event.detail)

      if (!result.success) return

      const { doc, index } = result.data

      doc.addEventListener('keydown', onKey)
      doc.addEventListener('keydown', relayKey)

      // The popover hears Escape only outside this frame.
      doc.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return

        setSelection(null)
        doc.getSelection()?.removeAllRanges()
      })

      doc.addEventListener('mouseup', (event) => {
        const selected = doc.getSelection()

        if (
          !selected ||
          selected.isCollapsed ||
          !selected.rangeCount ||
          !selected.toString().trim()
        )
          return

        const cfi = element.getCFI(index, selected.getRangeAt(0))
        const frame = doc.defaultView?.frameElement?.getBoundingClientRect()

        setSelection({
          x: (frame?.left ?? host.getBoundingClientRect().left) + event.clientX,
          y: (frame?.top ?? host.getBoundingClientRect().top) + event.clientY + 12,
          value: {
            book_id: book.id,
            locator: { kind: 'epub', cfi },
            color: 'yellow',
            body: '',
            mark: { type: 'highlight', quote: selected.toString().trim() },
          },
        })
      })
    }

    // Draw annotations
    const drawAnnotation = (event: Event): void => {
      if (!(event instanceof CustomEvent)) return

      const result = DrawSchema.safeParse(event.detail)

      if (!result.success) return

      const { annotation, draw, range } = result.data

      if (annotation.note) {
        draw(
          (rects, options) => {
            const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')
            const rect = rects[0] ?? anchorRect(range)
            const marker = document.createElementNS('http://www.w3.org/2000/svg', 'rect')

            marker.setAttribute('x', String(rect.left - 22))
            marker.setAttribute('y', String(rect.top))
            marker.setAttribute('width', '18')
            marker.setAttribute('height', '18')
            marker.setAttribute('rx', '3')
            marker.setAttribute('fill', options?.color ?? colorValues.yellow)

            marker.setAttribute(
              'stroke',
              flashRef.current === annotation.id ? '#ce8e38' : '#776633',
            )

            marker.setAttribute('stroke-width', flashRef.current === annotation.id ? '4' : '1')

            marker.style.pointerEvents = 'all'
            marker.style.cursor = 'pointer'
            marker.setAttribute('role', 'button')
            marker.setAttribute('tabindex', '0')
            marker.setAttribute('aria-label', 'Open sticky note')

            const open = (): void => {
              const item = marksRef.current.annotations.find((item) => item.id === annotation.id)

              if (item)
                setSelection({
                  value: item,
                  x: host.getBoundingClientRect().left + host.clientWidth / 2,
                  y: host.getBoundingClientRect().top + 80,
                })
            }

            marker.addEventListener('click', (event) => {
              event.stopPropagation()
              open()
            })

            marker.addEventListener('keydown', (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                open()
              }
            })

            group.append(marker)

            return group
          },
          { color: annotation.color ?? colorValues.yellow },
        )
      } else
        draw(
          (rects, options) => {
            const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')

            group.append(Overlayer.highlight(rects, options))
            if (flashRef.current === annotation.id)
              group.append(Overlayer.outline(rects, { color: '#ce8e38' }))

            return group
          },
          { color: annotation.color ?? colorValues.yellow },
        )
    }

    // Open an annotation
    const showAnnotation = (event: Event): void => {
      if (!(event instanceof CustomEvent)) return

      const result = z.object({ value: z.string() }).safeParse(event.detail)

      if (!result.success) return

      const item = marksRef.current.annotations.find(
        (item) => item.locator.kind === 'epub' && item.locator.cfi === result.data.value,
      )

      if (
        item &&
        !element.renderer
          .getContents()
          .some((content) => content.doc.getSelection()?.toString().trim())
      )
        setSelection({
          value: item,
          x: host.getBoundingClientRect().left + host.clientWidth / 2,
          y: host.getBoundingClientRect().top + 80,
        })
    }

    // Restore annotations
    const restoreAnnotations = (): void => {
      // create-overlay fires before Foliate installs the overlayer on its section.
      queueMicrotask(() => {
        if (cancelled) return

        for (const item of marksRef.current.annotations)
          if (item.locator.kind === 'epub')
            void element
              .addAnnotation({
                value: item.locator.cfi,
                color: colorValues[item.color],
                id: item.id,
                note: item.mark.type === 'note',
              })
              .catch((error) => setError(String(error)))
      })
    }

    // Persist progress
    const relocate = (event: Event): void => {
      if (cancelled || !(event instanceof CustomEvent)) return

      const result = RelocationSchema.safeParse(event.detail)

      if (!result.success) return

      const location = result.data
      const fraction = Math.min(1, Math.max(0, location.fraction))

      setProgress(fraction)
      setCfi(location.cfi)
      setLocationPage(location.location ? location.location.current + 1 : null)
      setLabel(location.tocItem?.label ?? '')

      callback.current?.({
        id: book.id,
        locator: { kind: 'epub', cfi: location.cfi },
        progress: fraction,
      })
    }

    // Event wiring
    element.addEventListener('draw-annotation', drawAnnotation)
    element.addEventListener('show-annotation', showAnnotation)
    element.addEventListener('create-overlay', restoreAnnotations)
    element.addEventListener('load', onLoad)
    element.addEventListener('relocate', relocate)
    element.addEventListener('external-link', (event) => event.preventDefault())

    host.addEventListener('keydown', onKey)

    // Open the book
    void element
      .open(bookUrl(book.id))
      .then(async () => {
        if (cancelled) return

        setToc(element.book.toc ?? [])

        element.renderer.setAttribute('max-column-count', '1')
        element.renderer.setAttribute('gap', '7%')

        applyStyle()

        await element.init({
          lastLocation: start?.kind === 'epub' ? start.cfi : undefined,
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

    // Cleanup
    return () => {
      cancelled = true

      host.removeEventListener('keydown', onKey)
      element.removeEventListener('draw-annotation', drawAnnotation)
      element.removeEventListener('show-annotation', showAnnotation)
      element.removeEventListener('create-overlay', restoreAnnotations)
      element.removeEventListener('load', onLoad)
      element.removeEventListener('relocate', relocate)

      element.close()
      element.book?.destroy?.()
      element.remove()
      view.current = null
    }
  }, [book.id, start, applyStyle])

  // Sync annotations into the view
  const rendered = useRef<string[]>([])

  useEffect(() => {
    const element = view.current

    if (!element || !ready) return

    const previous = rendered.current

    const current = marks.annotations.flatMap((item) =>
      item.locator.kind === 'epub' ? [item.locator.cfi] : [],
    )

    rendered.current = current

    void (async () => {
      for (const value of previous)
        if (!current.includes(value)) await element.deleteAnnotation({ value })

      for (const item of marks.annotations)
        if (item.locator.kind === 'epub') {
          const result = await element.addAnnotation({
            value: item.locator.cfi,
            color: colorValues[item.color],
            id: item.id,
            note: item.mark.type === 'note',
          })

          if (result) setChapters((chapters) => ({ ...chapters, [item.id]: result.label }))
        }
    })().catch((error) => setError(String(error)))
  }, [marks.annotations, ready, flash])

  // Navigation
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
      {/* Annotation popover */}
      {selection && (
        <AnnotationPopover
          key={'id' in selection.value ? selection.value.id : JSON.stringify(selection.value)}
          selection={selection}
          store={marks}
          translation={translation}
          onClose={closeSelection}
        />
      )}

      {/* Reader */}
      <div
        className="epub-reader"
        style={{ '--reading-background': palette.background } as React.CSSProperties}
      >
        {marks.error && (
          <Alert variant="destructive" className="m-4 w-auto">
            <AlertDescription>{marks.error}</AlertDescription>
          </Alert>
        )}

        {/* Toolbar */}
        <div className="reader-toolbar">
          <span>{label || 'Reading'}</span>
          <Button
            variant="ghost"
            disabled={!ready || !cfi}
            onClick={() => {
              closeSelection()
              const box = container.current?.getBoundingClientRect()

              setSelection({
                x: (box?.left ?? 0) + (box?.width ?? 600) / 2,
                y: (box?.top ?? 100) + 60,
                value: {
                  book_id: book.id,
                  color: 'yellow',
                  body: '',
                  locator: { kind: 'epub', cfi: collapse(cfi) },
                  mark: { type: 'note' },
                },
              })
            }}
          >
            <StickyNote size={16} />
            Sticky note
          </Button>
          <span aria-label="Reading progress">{Math.round(progress * 100)}% read</span>
        </div>

        {/* Load state */}
        {error && (
          <Alert variant="destructive" className="m-4 w-auto">
            <AlertDescription>Could not open the EPUB. {error}</AlertDescription>
          </Alert>
        )}
        {!ready && !error && (
          <p className="epub-loading flex items-center justify-center gap-2 p-12 text-muted-foreground">
            <Spinner aria-hidden="true" />
            Opening book…
          </p>
        )}

        {/* Book content */}
        <div
          className="epub-content"
          ref={container}
          tabIndex={0}
          aria-label="EPUB reader"
          data-cfi={cfi}
        />

        {/* Page navigation */}
        <div className="epub-navigation">
          <Button variant="ghost" disabled={!ready || navigating} onClick={() => navigate('prev')}>
            <ChevronLeft size={17} /> Previous
          </Button>
          <span>{label}</span>
          <Button variant="ghost" disabled={!ready || navigating} onClick={() => navigate('next')}>
            Next <ChevronRight size={17} />
          </Button>
        </div>
      </div>

      {/* Side panel */}
      {panel && (
        <NotesPanel
          {...panel}
          store={marks}
          chapter={(item) => chapters[item.id] || ''}
          onJump={(item) => {
            if (item.locator.kind !== 'epub' || !view.current) return

            const element = view.current
            const value = item.locator.cfi

            setSelection(null)
            clearTimeout(flashTimer.current)

            void element
              .goTo(value)
              .then(() => {
                setFlash(item.id)
                flashTimer.current = setTimeout(() => setFlash(''), 1600)
              })
              .catch((error) => setError(String(error)))
          }}
        >
          {toc.length ? (
            <nav aria-label="Table of contents">
              <Toc items={toc} onNavigate={navigate} disabled={navigating} />
            </nav>
          ) : (
            <p>This book has no table of contents.</p>
          )}
        </NotesPanel>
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
          <Button
            variant="link"
            className="h-auto w-full justify-start whitespace-normal px-0 py-3 text-left text-[13px] leading-[1.6] text-muted-foreground"
            disabled={disabled}
            onClick={() => onNavigate(item.href)}
          >
            {item.label}
          </Button>
          {item.subitems?.length ? (
            <Toc items={item.subitems} onNavigate={onNavigate} disabled={disabled} />
          ) : null}
        </li>
      ))}
    </ul>
  )
}

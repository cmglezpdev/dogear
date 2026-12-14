import { useRef, useState, type PointerEvent } from 'react'
import { StickyNote } from 'lucide-react'
import type { Annotation, Point } from '@shared/contracts'
import { colorValues, defaultNotePoint } from '@shared/annotationLook'
import { plainText } from '@shared/markdown'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { AnnotationStore, PopoverSelection } from './annotations'

const dragThreshold = 4

type Press =
  | { kind: 'suppress-click' }
  | { kind: 'pressed' | 'dragging'; pointerId: number; start: Point; offset: Point }

function pointUnder(event: PointerEvent<HTMLButtonElement>, offset: Point): Point | null {
  const bounds = event.currentTarget.closest('.pdf-position')?.getBoundingClientRect()

  if (!bounds) return null

  return {
    x: Math.max(0, Math.min(1, (event.clientX - bounds.left - offset.x) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top - offset.y) / bounds.height)),
  }
}

export function PdfNoteMarker({
  annotation,
  flash,
  onOpen,
  onDragStart,
  onMove,
}: {
  annotation: Annotation
  flash: string
  onOpen: (selection: PopoverSelection) => void
  onDragStart: () => void
  onMove: AnnotationStore['update']
}) {
  const [point, setPoint] = useState<Point | null>(null)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const press = useRef<Press | null>(null)

  const held = (event: PointerEvent) => {
    const current = press.current

    return current && current.kind !== 'suppress-click' && current.pointerId === event.pointerId
      ? current
      : null
  }

  const stored =
    annotation.mark.type === 'note' && 'point' in annotation.mark && annotation.mark.point
      ? annotation.mark.point
      : defaultNotePoint

  const position = point ?? stored

  const cancel = (event: PointerEvent<HTMLButtonElement>): void => {
    if (!held(event)) return

    setPoint(null)
    press.current = { kind: 'suppress-click' }
    delete event.currentTarget.dataset.dragging
  }

  return (
    <Tooltip open={tooltipOpen} onOpenChange={(open) => setTooltipOpen(open && !press.current)}>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={`pdf-note-marker ${flash === annotation.id ? 'mark-flash' : ''}`}
          aria-label={`Open sticky note: ${plainText(annotation.body) || 'No comment'}`}
          style={{
            left: `${position.x * 100}%`,
            top: `${position.y * 100}%`,
            background: colorValues[annotation.color],
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return

            const bounds = event.currentTarget.closest('.pdf-position')?.getBoundingClientRect()

            if (!bounds) return

            press.current = {
              kind: 'pressed',
              pointerId: event.pointerId,
              start: { x: event.clientX, y: event.clientY },
              offset: {
                x: event.clientX - bounds.left - position.x * bounds.width,
                y: event.clientY - bounds.top - position.y * bounds.height,
              },
            }

            setTooltipOpen(false)
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            const current = held(event)

            if (!current) return

            if (
              current.kind === 'pressed' &&
              Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y) <
                dragThreshold
            )
              return

            if (current.kind === 'pressed') onDragStart()

            current.kind = 'dragging'
            event.currentTarget.dataset.dragging = 'true'
            setPoint(pointUnder(event, current.offset))
          }}
          onPointerUp={(event) => {
            const current = held(event)

            if (!current) return

            const dropped = current.kind === 'dragging' ? pointUnder(event, current.offset) : null

            press.current = dropped ? { kind: 'suppress-click' } : null
            delete event.currentTarget.dataset.dragging

            if (!dropped || annotation.locator.kind !== 'pdf') return

            setPoint(dropped)

            void onMove({
              ...annotation,
              locator: annotation.locator,
              mark: { type: 'note', point: dropped },
            }).finally(() => setPoint((latest) => (latest === dropped ? null : latest)))
          }}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onMouseUp={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            const suppress = press.current?.kind === 'suppress-click' && event.detail !== 0

            press.current = null
            if (suppress) return

            onOpen({
              value:
                point && annotation.locator.kind === 'pdf'
                  ? { ...annotation, locator: annotation.locator, mark: { type: 'note', point } }
                  : annotation,
              x: event.clientX,
              y: event.clientY + 12,
            })
          }}
        >
          <StickyNote size={17} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{plainText(annotation.body) || 'Sticky note'}</TooltipContent>
    </Tooltip>
  )
}

import { useRef, useState, type PointerEvent } from 'react'
import type { Annotation, AnnotationColor, Point, Stroke } from '@shared/contracts'
import { colorValues } from './annotations'

export type InkTool = 'read' | 'note' | 'pen' | 'eraser'

function distanceToSegment(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x,
    dy = end.y - start.y

  const length = dx * dx + dy * dy

  const t = length
    ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length))
    : 0

  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy)
}

export function PdfInk({
  annotations,
  width,
  height,
  tool,
  color,
  flash,
  onStroke,
  onErase,
}: {
  annotations: Annotation[]
  width: number
  height: number
  tool: InkTool
  color: AnnotationColor
  flash: string
  onStroke: (stroke: Stroke) => void
  onErase: (item: Annotation, strokes: Stroke[]) => Promise<void>
}) {
  const [draft, setDraft] = useState<Point[]>([])

  const drawing = useRef<{ pointerId: number; points: Point[] } | null>(null)
  const erasing = useRef<{ pointerId: number; point: Point } | null>(null)
  const pending = useRef(new Set<string>())

  const active = tool === 'pen' || tool === 'eraser'

  const pointAt = (event: PointerEvent<SVGSVGElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect()

    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    }
  }

  const erase = (point: Point, previous: Point): void => {
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot((point.x - previous.x) * width, (point.y - previous.y) * height) / 4),
    )

    const samples = Array.from({ length: steps + 1 }, (_, index) => ({
      x: (previous.x + ((point.x - previous.x) * index) / steps) * width,
      y: (previous.y + ((point.y - previous.y) * index) / steps) * height,
    }))

    for (const item of annotations) {
      if (item.mark.type !== 'ink' || pending.current.has(item.id)) continue

      const strokes = item.mark.strokes.filter(
        (stroke) =>
          !samples.some((point) =>
            stroke.points.some((end, index, points) => {
              if (!index) return false

              const start = points[index - 1]

              return (
                distanceToSegment(
                  point,
                  { x: start.x * width, y: start.y * height },
                  { x: end.x * width, y: end.y * height },
                ) <=
                10 + (stroke.width * width) / 2
              )
            }),
          ),
      )

      if (strokes.length === item.mark.strokes.length) continue

      pending.current.add(item.id)
      void onErase(item, strokes).finally(() => pending.current.delete(item.id))
    }
  }

  const pointsAttribute = (points: Point[]): string =>
    points.map((point) => `${point.x * width},${point.y * height}`).join(' ')

  return (
    <svg
      className={`pdf-ink ${active ? 'ink-active' : ''}`}
      data-tool={tool}
      aria-label={tool === 'eraser' ? 'Borrar trazos' : 'Dibujar en la página'}
      viewBox={`0 0 ${width} ${height}`}
      style={{ cursor: tool === 'eraser' ? 'cell' : 'crosshair' }}
      onPointerDown={(event) => {
        if (!active || event.button !== 0) return

        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        const point = pointAt(event)

        if (tool === 'pen') {
          drawing.current = { pointerId: event.pointerId, points: [point] }
          setDraft([point])
        } else {
          erasing.current = { pointerId: event.pointerId, point }
          erase(point, point)
        }
      }}
      onPointerMove={(event) => {
        const point = pointAt(event)

        if (drawing.current?.pointerId === event.pointerId) {
          drawing.current.points.push(point)
          setDraft([...drawing.current.points])
        }

        if (erasing.current?.pointerId === event.pointerId) {
          erase(point, erasing.current.point)
          erasing.current.point = point
        }
      }}
      onPointerUp={(event) => {
        if (drawing.current?.pointerId === event.pointerId) {
          const points = [...drawing.current.points, pointAt(event)]

          drawing.current = null
          setDraft([])
          onStroke({ points, width: 0.0035 })
        }

        erasing.current = null
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId)
      }}
      onPointerCancel={() => {
        drawing.current = null
        erasing.current = null
        setDraft([])
      }}
      onLostPointerCapture={() => {
        drawing.current = null
        erasing.current = null
        setDraft([])
      }}
    >
      {/* Saved strokes */}
      {annotations.map(
        (item) =>
          item.mark.type === 'ink' &&
          item.mark.strokes.map((stroke, index) => (
            <polyline
              key={`${item.id}-${index}`}
              className={`ink-stroke ${flash === item.id ? 'mark-flash' : ''}`}
              data-annotation-id={item.id}
              points={pointsAttribute(stroke.points)}
              fill="none"
              stroke={colorValues[item.color]}
              strokeWidth={stroke.width * width}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )),
      )}

      {/* Stroke in progress */}
      {draft.length > 0 && (
        <polyline
          points={pointsAttribute(draft)}
          fill="none"
          stroke={colorValues[color]}
          strokeWidth={0.0035 * width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  )
}

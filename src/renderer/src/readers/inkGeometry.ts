import type { Point, Stroke } from '@shared/contracts'

function distanceToSegment(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x,
    dy = end.y - start.y

  const length = dx * dx + dy * dy

  const t = length
    ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length))
    : 0

  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy)
}

export function hitsStroke(
  stroke: Stroke,
  pointPx: Point,
  pageWidth: number,
  pageHeight: number,
  radiusPx: number,
): boolean {
  return stroke.points.some((end, index, points) => {
    if (!index) return false

    const start = points[index - 1]

    return (
      distanceToSegment(
        pointPx,
        { x: start.x * pageWidth, y: start.y * pageHeight },
        { x: end.x * pageWidth, y: end.y * pageHeight },
      ) <=
      radiusPx + (stroke.width * pageWidth) / 2
    )
  })
}

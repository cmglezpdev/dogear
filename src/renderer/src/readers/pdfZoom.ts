export interface PdfPageLayout {
  page: number
  top: number
  width: number
  height: number
}

export interface ZoomOrigin {
  layout: readonly PdfPageLayout[]
  width: number
  scrollLeft: number
  scrollTop: number
  pointer: { x: number; y: number }
}

export function zoomScroll(
  origin: ZoomOrigin,
  layout: readonly PdfPageLayout[],
  width: number,
): { left: number; top: number } | null {
  const y = origin.scrollTop + origin.pointer.y
  const before = origin.layout.findLast((item) => item.top <= y) ?? origin.layout[0]

  if (!before) return null

  const after = layout.find((item) => item.page === before.page)

  if (!after) return null

  const fractionY = Math.max(0, Math.min(1, (y - before.top) / before.height))
  // A pointer in a gap keeps its distance from the page edge. Gaps never scale.
  const gap = y - before.top - fractionY * before.height
  const left = (origin.width - before.width) / 2
  const fractionX = (origin.scrollLeft + origin.pointer.x - left) / before.width

  return {
    left: (width - after.width) / 2 + fractionX * after.width - origin.pointer.x,
    top: after.top + fractionY * after.height + gap - origin.pointer.y,
  }
}

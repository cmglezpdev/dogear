import { expect, test } from 'vitest'
import { zoomScroll, type ZoomOrigin } from '@/readers/pdfZoom'

const before = [
  { page: 1, top: 24, width: 400, height: 600 },
  { page: 2, top: 648, width: 300, height: 500 },
]

const after = [
  { page: 1, top: 24, width: 800, height: 1200 },
  { page: 2, top: 1248, width: 600, height: 1000 },
]

const origin: ZoomOrigin = {
  layout: before,
  width: 464,
  scrollLeft: 0,
  scrollTop: 0,
  pointer: { x: 152, y: 264 },
}

test('keeps the page point under the pointer as a centred page becomes wider', () => {
  expect(zoomScroll(origin, after, 864)).toEqual({ left: 120, top: 240 })
})

test('includes existing horizontal and vertical scroll and each page width', () => {
  expect(
    zoomScroll(
      { ...origin, scrollLeft: 50, scrollTop: 700, pointer: { x: 180, y: 148 } },
      after,
      864,
    ),
  ).toEqual({ left: 248, top: 1500 })
})

test('preserves the fixed gap after a page instead of scaling it', () => {
  expect(zoomScroll({ ...origin, pointer: { x: 152, y: 634 } }, after, 864)).toEqual({
    left: 120,
    top: 600,
  })
})

test('keeps the top margin fixed', () => {
  expect(zoomScroll({ ...origin, pointer: { x: 152, y: 12 } }, after, 864)?.top).toBe(0)
})

test('reversing the zoom restores the same point and scroll', () => {
  const position = zoomScroll(origin, after, 864)!

  expect(
    zoomScroll(
      { ...origin, layout: after, width: 864, scrollLeft: position.left, scrollTop: position.top },
      before,
      464,
    ),
  ).toEqual({ left: 0, top: 0 })
})

test('has no anchor while the document is loading', () => {
  expect(zoomScroll({ ...origin, layout: [] }, [], 464)).toBeNull()
})

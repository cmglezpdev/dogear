import { expect, test } from 'vitest'
import type { Stroke } from '@shared/contracts'
import { hitsStroke } from '@/readers/inkGeometry'

const stroke: Stroke = {
  points: [
    { x: 0.1, y: 0.2 },
    { x: 0.9, y: 0.8 },
  ],
  width: 0.01,
}

test('hits between sampled points and includes half the stroke width', () => {
  expect(hitsStroke(stroke, { x: 250, y: 500 }, 500, 1000, 6)).toBe(true)
  expect(hitsStroke(stroke, { x: 256, y: 500 }, 500, 1000, 6)).toBe(true)
  expect(hitsStroke(stroke, { x: 270, y: 500 }, 500, 1000, 6)).toBe(false)
})

test('measures distance in page pixels on a non-square page', () => {
  const horizontal: Stroke = {
    points: [
      { x: 0.2, y: 0.3 },
      { x: 0.8, y: 0.3 },
    ],
    width: 0.01,
  }

  expect(hitsStroke(horizontal, { x: 300, y: 307 }, 500, 1000, 6)).toBe(true)
  expect(hitsStroke(horizontal, { x: 300, y: 309 }, 500, 1000, 6)).toBe(false)
  expect(hitsStroke(horizontal, { x: 91, y: 300 }, 500, 1000, 6)).toBe(false)
  expect(hitsStroke(horizontal, { x: 91, y: 300 }, 500, 1000, 10)).toBe(true)
})

test('a dot with equal endpoints is hittable', () => {
  const dot: Stroke = {
    points: [
      { x: 0.5, y: 0.2 },
      { x: 0.5, y: 0.2 },
    ],
    width: 0.01,
  }

  expect(hitsStroke(dot, { x: 250, y: 200 }, 500, 1000, 6)).toBe(true)
  expect(hitsStroke(dot, { x: 255, y: 205 }, 500, 1000, 6)).toBe(true)
  expect(hitsStroke(dot, { x: 259, y: 200 }, 500, 1000, 6)).toBe(false)
})

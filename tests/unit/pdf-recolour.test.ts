import { describe, expect, it } from 'vitest'
import { recolourPage } from '@/readers/pdfRecolour'

const colors = { background: [32, 34, 30], foreground: [227, 229, 219] } as const

const page = (...pixels: number[][]): Uint8ClampedArray =>
  Uint8ClampedArray.from(pixels.flatMap((pixel) => [...pixel, 255]))

describe('recolourPage', () => {
  it('turns paper into the background, ink into the foreground and greys into shades between', () => {
    const pixels = page([255, 255, 255], [0, 0, 0], [128, 128, 128])

    recolourPage(pixels, 3, 1, colors)

    expect(Array.from(pixels.subarray(0, 8))).toEqual([32, 34, 30, 255, 227, 229, 219, 255])
    expect(pixels[8]).toBeGreaterThan(32)
    expect(pixels[8]).toBeLessThan(227)
  })

  it('keeps the pixels inside an image and recolours the paper around it', () => {
    const red = [200, 30, 30]
    const white = [255, 255, 255]
    // A 4 × 2 page whose right half is an image, given as three corners in 0..1.
    const pixels = page(white, white, red, red, white, white, red, red)

    recolourPage(pixels, 4, 2, colors, [0.5, 0, 0.5, 1, 1, 0])

    expect(Array.from(pixels.subarray(0, 4))).toEqual([32, 34, 30, 255])
    expect(Array.from(pixels.subarray(8, 16))).toEqual([...red, 255, ...red, 255])
    expect(Array.from(pixels.subarray(24, 32))).toEqual([...red, 255, ...red, 255])
  })
})

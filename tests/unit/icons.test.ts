import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const sizes = [16, 32, 64, 128, 256, 512, 1024]

describe('app icon', () => {
  it.each(sizes)('has a square %i px PNG', (size) => {
    const png = readFileSync(new URL(`../../resources/icons/icon-${size}.png`, import.meta.url))

    // A PNG starts with an 8-byte signature and the IHDR chunk: width at byte 16, height at byte 20.
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(size)
    expect(png.readUInt32BE(20)).toBe(size)
  })
})

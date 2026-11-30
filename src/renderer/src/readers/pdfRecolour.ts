import type { Rgb } from './themes'

// Recolours a rendered PDF page in place: white paper becomes `background`, black ink becomes
// `foreground`, and every shade between follows its luminance. The pixels inside `images` keep their
// colours, so a photo is not inverted. PDF.js `pageColors` is not used because it recolours images too.
export function recolourPage(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  colors: { background: Rgb; foreground: Rgb },
  images: ArrayLike<number> = [],
): void {
  const keep = imageMask(images, width, height)
  const { background, foreground } = colors

  // One table per channel, indexed by luminance 0..255.
  const tables = [0, 1, 2].map((channel) =>
    Uint8ClampedArray.from(
      { length: 256 },
      (_, level) =>
        foreground[channel] + ((background[channel] - foreground[channel]) * level) / 255,
    ),
  )

  for (let pixel = 0, i = 0; pixel < width * height; pixel++, i += 4) {
    if (keep?.[pixel]) continue

    // Rec. 709 weights scaled to sum to 256, so white maps to level 255.
    const level = (54 * pixels[i] + 183 * pixels[i + 1] + 19 * pixels[i + 2]) >> 8

    pixels[i] = tables[0][level]
    pixels[i + 1] = tables[1][level]
    pixels[i + 2] = tables[2][level]
  }
}

// PDF.js reports each image as three corners of its parallelogram, normalised to 0..1, six numbers
// per image. The mask covers the bounding box of each one.
function imageMask(images: ArrayLike<number>, width: number, height: number): Uint8Array | null {
  if (!images.length) return null

  const mask = new Uint8Array(width * height)

  for (let i = 0; i + 5 < images.length; i += 6) {
    const xs = [images[i], images[i + 2], images[i + 4], images[i + 2] + images[i + 4] - images[i]]

    const ys = [
      images[i + 1],
      images[i + 3],
      images[i + 5],
      images[i + 3] + images[i + 5] - images[i + 1],
    ]

    const left = Math.max(0, Math.floor(Math.min(...xs) * width))
    const right = Math.min(width, Math.ceil(Math.max(...xs) * width))
    const top = Math.max(0, Math.floor(Math.min(...ys) * height))
    const bottom = Math.min(height, Math.ceil(Math.max(...ys) * height))

    for (let y = top; y < bottom; y++) mask.fill(1, y * width + left, y * width + right)
  }

  return mask
}

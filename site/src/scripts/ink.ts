import { query } from '@/scripts/dom'

// Redraws the circle at the size of the words it surrounds, so the dash that animates it has the
// length of the stroke on screen.
export function startInk(): void {
  const svg = query('[data-ink]', SVGSVGElement)
  const path = query('path', SVGPathElement, svg)
  const shape = path.getAttribute('d') ?? ''
  const { width: shapeWidth, height: shapeHeight } = svg.viewBox.baseVal

  const draw = () => {
    const { width, height } = svg.getBoundingClientRect()
    let index = 0

    const scaled = shape.replace(/-?\d+/g, (value) => {
      const scale = index++ % 2 ? height / shapeHeight : width / shapeWidth

      return (Number(value) * scale).toFixed(1)
    })

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    path.setAttribute('d', scaled)
    // The round cap would show as a dot without the 2 extra pixels.
    path.style.setProperty('--length', String(path.getTotalLength() + 2))
  }

  draw()
  new ResizeObserver(draw).observe(svg)
}

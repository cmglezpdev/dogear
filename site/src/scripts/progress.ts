import { clamp, query } from '@/scripts/dom'

const scrollLength = (): number => document.documentElement.scrollHeight - innerHeight

export function readPlace(): number {
  return scrollLength() > 0 ? clamp(scrollY / scrollLength(), 0, 1) : 0
}

export function goToPlace(place: number): void {
  scrollTo({ top: place * scrollLength() })
}

export function startProgress(): void {
  const line = query('[data-progress]', HTMLElement)

  const draw = () => {
    line.style.scale = `${readPlace()} 1`
  }

  draw()
  addEventListener('scroll', draw, { passive: true })
}

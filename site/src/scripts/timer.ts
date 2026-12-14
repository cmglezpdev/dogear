import { query } from '@/scripts/dom'

const twoDigits = (value: number): string => String(value).padStart(2, '0')

export function startTimer(): void {
  const timer = query('[data-timer]', HTMLButtonElement)
  const faces = document.querySelectorAll('[data-time]')
  let seconds = 0
  let isRunning = true

  setInterval(() => {
    if (!isRunning || document.hidden) return

    seconds += 1

    const time = `${twoDigits(Math.floor(seconds / 60))}:${twoDigits(seconds % 60)}`

    for (const face of faces) face.textContent = time
  }, 1000)

  timer.addEventListener('click', () => {
    isRunning = !isRunning
    timer.setAttribute('aria-pressed', String(!isRunning))
  })
}

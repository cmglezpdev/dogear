// "0 min", "<1 min", "12 min" or "1 h 05 min". Always display whole minutes, never seconds.
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))

  if (seconds < 60) return seconds === 0 ? '0 min' : '<1 min'

  const minutes = Math.floor(seconds / 60)

  if (minutes < 60) return `${minutes} min`

  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}

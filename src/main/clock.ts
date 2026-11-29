import { DaySchema, type Day } from '@shared/contracts'

export interface Clock {
  now(): Date
}

export const systemClock: Clock = { now: () => new Date() }

// `DOGEAR_NOW` (an ISO date-time; without an offset it is local time) names the instant the app
// starts at. Time still passes from there, so one launch can cross a midnight.
export function clockFromEnv(value: string | undefined, real: Clock = systemClock): Clock {
  if (!value) return real

  const start = new Date(value)

  if (Number.isNaN(start.getTime())) throw new Error(`DOGEAR_NOW no es una fecha válida: ${value}`)

  const offset = start.getTime() - real.now().getTime()

  return { now: () => new Date(real.now().getTime() + offset) }
}

// The local calendar date, which is what a reader means by "today".
export function localDay(date: Date): Day {
  const pad = (value: number): string => String(value).padStart(2, '0')

  return DaySchema.parse(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`)
}

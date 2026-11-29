import { DaySchema, type Day, type DayActivity } from './contracts'

// Date maths

export const HEATMAP_WEEKS = 53

const DAY_MS = 86_400_000

function utcMs(day: string): number {
  const [year, month, date] = day.split('-').map(Number)

  return Date.UTC(year, month - 1, date)
}

// Calendar arithmetic on dates, with no time of day, so daylight saving cannot shift a day.
export function addDays(day: Day, count: number): Day {
  return DaySchema.parse(new Date(utcMs(day) + count * DAY_MS).toISOString().slice(0, 10))
}

// Monday is 0 and Sunday is 6.
export function weekdayIndex(day: Day): number {
  return (new Date(utcMs(day)).getUTCDay() + 6) % 7
}

// The grid is 53 week columns that end with the week of `today`, each starting on a Monday.
export function heatmapStart(today: Day): Day {
  return addDays(today, -weekdayIndex(today) - (HEATMAP_WEEKS - 1) * 7)
}

// Streaks

// `days` holds every day with a page visit or a saved session. Days after `today` are ignored.
// The current streak stays alive while the last counted day is today or yesterday.
export function computeStreaks(
  days: readonly string[],
  today: Day,
): { current: number; longest: number } {
  const counted = [...new Set(days)].filter((day) => day <= today).sort()
  let longest = 0
  let run = 0
  let previous: number | undefined

  for (const day of counted) {
    const ms = utcMs(day)

    run = previous !== undefined && ms - previous === DAY_MS ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = ms
  }

  const last = counted.at(-1)
  const alive = last !== undefined && (last === today || last === addDays(today, -1))

  return { current: alive ? run : 0, longest }
}

// Heatmap

export type HeatLevel = 0 | 1 | 2 | 3 | 4

// Level 0 is no activity. The other four split the busiest day's value into quarters.
export function heatLevel(value: number, max: number): HeatLevel {
  if (value <= 0 || max <= 0) return 0

  return Math.min(4, Math.max(1, Math.ceil((value / max) * 4))) as HeatLevel
}

export interface HeatmapCell extends DayActivity {
  future: boolean
  level: HeatLevel
}

export type HeatmapMetric = 'pages' | 'seconds'

export function buildHeatmap(
  today: Day,
  activity: readonly DayActivity[],
  metric: HeatmapMetric,
): HeatmapCell[][] {
  const byDay = new Map(activity.map((item) => [item.day, item]))
  const start = heatmapStart(today)
  const max = Math.max(0, ...activity.map((item) => item[metric]))

  return Array.from({ length: HEATMAP_WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (_, row) => {
      const day = addDays(start, week * 7 + row)
      const found = byDay.get(day)
      const value = found?.[metric] ?? 0

      return {
        day,
        pages: found?.pages ?? 0,
        seconds: found?.seconds ?? 0,
        future: day > today,
        level: heatLevel(value, max),
      }
    }),
  )
}

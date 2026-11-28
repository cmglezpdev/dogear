import type { Day } from '../../../shared/contracts'
const long = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric' })
const short = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' })
const month = new Intl.DateTimeFormat('es', { month: 'short' })
function local(day: Day): Date {
  const [year, monthIndex, date] = day.split('-').map(Number)
  return new Date(year, monthIndex - 1, date)
}
export const longDate = (day: Day): string => long.format(local(day))
export const shortDate = (day: Day): string => short.format(local(day))
export const monthName = (day: Day): string => month.format(local(day)).replace('.', '')
export const monthOf = (day: Day): number => Number(day.slice(5, 7))
export const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

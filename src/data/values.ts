import type { Calendar, DateValue, FDate } from './model'
import { daysInMonth, sortKey } from './calendar'

export function makeDateValue(cal: Calendar, date: FDate, endDate?: FDate): DateValue {
  const key = sortKey(cal, date)
  if (!endDate) return { date, key }
  const endKey = sortKey(cal, endDate)
  if (endKey < key) throw new Error('Конец периода раньше начала')
  return { date, endDate, key, endKey }
}
export const isDateValue = (v: unknown): v is DateValue =>
  !!v && typeof v === 'object' && typeof (v as DateValue).key === 'number' && !!(v as DateValue).date

export function normalizeDate(cal: Calendar, d: FDate): FDate {
  if (!Number.isInteger(d.year)) throw new Error('Год должен быть целым числом')
  const out: FDate = { calendarId: cal.id, year: d.year, precision: d.precision }
  if (d.precision === 'year') return out
  const month = d.month ?? 1
  if (!Number.isInteger(month) || month < 1 || month > cal.months.length) throw new Error(`Месяц должен быть от 1 до ${cal.months.length}`)
  out.month = month
  if (d.precision === 'month') return out
  const day = d.day ?? 1
  const max = daysInMonth(cal, d.year, month)
  if (!Number.isInteger(day) || day < 1 || day > max) throw new Error(`День должен быть от 1 до ${max}`)
  out.day = day
  if (d.precision === 'day') return out
  const minutes = d.minutes ?? 0
  const perDay = cal.hoursPerDay * cal.minutesPerHour
  if (!Number.isInteger(minutes) || minutes < 0 || minutes >= perDay) throw new Error('Время вне суток этого календаря')
  out.minutes = minutes
  return out
}

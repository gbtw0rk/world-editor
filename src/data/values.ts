import type { Calendar, DateValue, FDate } from './model'
import { sortKey } from './calendar'

/** Собирает значение свойства «Дата». Календарь должен быть тем, в котором заданы даты. Период: конец не раньше начала. */
export function makeDateValue(cal: Calendar, date: FDate, endDate?: FDate): DateValue {
  const key = sortKey(cal, date)
  if (!endDate) return { date, key }
  const endKey = sortKey(cal, endDate)
  if (endKey < key) throw new Error('Конец периода раньше начала')
  return { date, endDate, key, endKey }
}
export const isDateValue = (v: unknown): v is DateValue =>
  !!v && typeof v === 'object' && typeof (v as DateValue).key === 'number' && !!(v as DateValue).date

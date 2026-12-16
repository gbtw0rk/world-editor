import type { Calendar, FDate } from './model'
import { uuid7 } from './id'

export function isLeap(cal: Calendar, y: number): boolean {
  const l = cal.leap
  if (!l) return false
  return y % l.every === 0 && (!l.exceptEvery || y % l.exceptEvery !== 0 || (!!l.unlessEvery && y % l.unlessEvery === 0))
}
export const baseYearDays = (cal: Calendar) => cal.months.reduce((s, m) => s + m.days, 0)
export function daysInMonth(cal: Calendar, y: number, m: number): number {
  return cal.months[m - 1].days + (cal.leap && cal.leap.month === m && isLeap(cal, y) ? cal.leap.extraDays : 0)
}
export function daysInYear(cal: Calendar, y: number): number {
  return baseYearDays(cal) + (cal.leap && isLeap(cal, y) ? cal.leap.extraDays : 0)
}
function leapsBefore(cal: Calendar, y: number): number {
  const l = cal.leap, n = y - 1
  if (!l) return 0
  return (Math.floor(n / l.every) - (l.exceptEvery ? Math.floor(n / l.exceptEvery) : 0) + (l.unlessEvery ? Math.floor(n / l.unlessEvery) : 0)) * l.extraDays
}
/** Номер дня от дня 1 года 1 этого календаря (день 1 года 1 = 0). */
export function dayNumber(cal: Calendar, d: { year: number; month?: number; day?: number }): number {
  const m = d.month ?? 1
  let before = 0
  for (let i = 1; i < m; i++) before += daysInMonth(cal, d.year, i)
  return (d.year - 1) * baseYearDays(cal) + leapsBefore(cal, d.year) + before + ((d.day ?? 1) - 1)
}
export function fromDayNumber(cal: Calendar, n: number): { year: number; month: number; day: number } {
  const avg = baseYearDays(cal) + (cal.leap ? cal.leap.extraDays / cal.leap.every : 0)
  let y = Math.floor(n / avg) + 1
  while (dayNumber(cal, { year: y }) > n) y--
  while (dayNumber(cal, { year: y + 1 }) <= n) y++
  let rem = n - dayNumber(cal, { year: y }), m = 1
  while (rem >= daysInMonth(cal, y, m)) { rem -= daysInMonth(cal, y, m); m++ }
  return { year: y, month: m, day: rem + 1 }
}
/** Ключ сортировки в шкале основного календаря: по нему строится хронология и проверяются интервалы. */
export const sortKey = (cal: Calendar, d: Pick<FDate, 'year' | 'month' | 'day'>) => dayNumber(cal, d) + cal.anchorOffset

export function gregorian(worldId: string): Calendar {
  const t = Date.now()
  const names = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь']
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return {
    id: uuid7(), worldId, createdAt: t, updatedAt: t, name: 'Григорианский',
    months: names.map((name, i) => ({ name, days: days[i] })),
    weekdays: ['Понедельник','Вторник','Среда','Четверг','Пятница','Суббота','Воскресенье'],
    leap: { every: 4, exceptEvery: 100, unlessEvery: 400, month: 2, extraDays: 1 },
    epochs: [{ name: 'н. э.', abbr: 'н. э.', startYear: 1 }],
    seasons: [{ name: 'Зима', month: 12, day: 1 }, { name: 'Весна', month: 3, day: 1 }, { name: 'Лето', month: 6, day: 1 }, { name: 'Осень', month: 9, day: 1 }],
    hoursPerDay: 24, minutesPerHour: 60, anchorOffset: 0,
  }
}

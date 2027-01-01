import { baseYearDays, dayNumber, daysInMonth, fromDayNumber } from './data/calendar'
import type { Calendar, FDate, Id, Precision } from './data/model'
import type { TimelineEvent } from './data/timeline.repo'

export const MIN_ZOOM = 0.0005
export const MAX_ZOOM = 400
export type Scale = 'years' | 'months' | 'days'
export const SCALE_LABEL: Record<Scale, string> = { years: 'Годы', months: 'Месяцы', days: 'Дни' }
export const SCALE_ORDER: Scale[] = ['years', 'months', 'days']
export const SCALE_ZOOM: Record<Scale, number> = { years: 0.08, months: 2, days: 40 }
export const SCALE_PRECISION: Record<Scale, Precision> = { years: 'year', months: 'month', days: 'day' }
export const PRECISION_LABEL: Record<Precision, string> = { year: 'Год', month: 'Месяц', day: 'День', time: 'Время' }

export interface Tick { key: number; label: string; sub?: string; major: boolean }
export interface Cell { year: number; month: number; day: number; key: number; inMonth: boolean }
export interface LaneInput { id: Id; start: number; end: number; labelDays: number }

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 1000000]
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export const clampZoom = (z: number) => clamp(z, MIN_ZOOM, MAX_ZOOM)
export const currentScale = (zoom: number): Scale => zoom < 0.5 ? 'years' : zoom < 10 ? 'months' : 'days'
export const localKey = (cal: Calendar, key: number) => key - cal.anchorOffset
export const absKey = (cal: Calendar, local: number) => local + cal.anchorOffset
export const averageYearDays = (cal: Calendar) => baseYearDays(cal) + (cal.leap ? cal.leap.extraDays / cal.leap.every : 0)
export const xOf = (key: number, center: number, zoom: number, width: number) => width / 2 + (key - center) * zoom
export const keyAt = (x: number, center: number, zoom: number, width: number) => center + (x - width / 2) / zoom

export function zoomAround(center: number, zoom: number, factor: number, anchorX: number, width: number): { center: number; zoom: number } {
  const next = clampZoom(zoom * factor)
  const anchorKey = keyAt(anchorX, center, zoom, width)
  return { zoom: next, center: anchorKey - (anchorX - width / 2) / next }
}

export function formatYear(cal: Calendar, year: number): string {
  const epoch = cal.epochs.filter(e => e.startYear <= year).sort((a, b) => b.startYear - a.startYear)[0]
  return epoch ? `${year - epoch.startYear + 1} ${epoch.abbr}` : String(year)
}

export function formatDate(cal: Calendar, d: FDate): string {
  const year = formatYear(cal, d.year)
  if (d.precision === 'year' || d.month === undefined) return year
  const month = cal.months[d.month - 1]?.name ?? String(d.month)
  if (d.precision === 'month' || d.day === undefined) return `${month} ${year}`
  const base = `${d.day} ${month} ${year}`
  if (d.precision !== 'time' || d.minutes === undefined) return base
  const h = Math.floor(d.minutes / cal.minutesPerHour), m = d.minutes % cal.minutesPerHour
  return `${base}, ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function dateFromKey(cal: Calendar, key: number, precision: Precision): FDate {
  const d = fromDayNumber(cal, Math.floor(localKey(cal, key)))
  const out: FDate = { calendarId: cal.id, year: d.year, precision }
  if (precision !== 'year') out.month = d.month
  if (precision === 'day' || precision === 'time') out.day = d.day
  if (precision === 'time') out.minutes = 0
  return out
}

export function ticksFor(cal: Calendar, fromKey: number, toKey: number, zoom: number): Tick[] {
  const from = Math.floor(localKey(cal, fromKey)), to = Math.ceil(localKey(cal, toKey))
  const avgMonth = averageYearDays(cal) / cal.months.length
  const out: Tick[] = []
  if (zoom * avgMonth < 40) {
    const pxYear = zoom * averageYearDays(cal)
    const step = STEPS.find(s => s * pxYear >= 90) ?? STEPS[STEPS.length - 1]
    const y0 = fromDayNumber(cal, from).year, y1 = fromDayNumber(cal, to).year
    for (let y = Math.floor(y0 / step) * step; y <= y1 && out.length < 400; y += step) out.push({ key: absKey(cal, dayNumber(cal, { year: y })), label: formatYear(cal, y), major: true })
    return out
  }
  const start = fromDayNumber(cal, from)
  if (zoom < 22) {
    let y = start.year, m = start.month
    while (out.length < 400) {
      const key = dayNumber(cal, { year: y, month: m })
      if (key > to) break
      out.push({ key: absKey(cal, key), label: cal.months[m - 1].name, sub: m === 1 ? formatYear(cal, y) : undefined, major: m === 1 })
      m++
      if (m > cal.months.length) { m = 1; y++ }
    }
    return out
  }
  for (let k = from, n = 0; k <= to && n < 400; k++, n++) {
    const d = fromDayNumber(cal, k)
    out.push({ key: absKey(cal, k), label: String(d.day), sub: d.day === 1 ? `${cal.months[d.month - 1].name} ${formatYear(cal, d.year)}` : undefined, major: d.day === 1 })
  }
  return out
}

export function assignLanes(items: LaneInput[], gapDays: number): Map<Id, number> {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id))
  const lanes: number[] = []
  const out = new Map<Id, number>()
  for (const it of sorted) {
    const occupied = Math.max(it.end, it.start + it.labelDays)
    let lane = lanes.findIndex(e => e + gapDays <= it.start)
    if (lane < 0) { lane = lanes.length; lanes.push(occupied) } else lanes[lane] = occupied
    out.set(it.id, lane)
  }
  return out
}

export function fitView(cal: Calendar, events: Pick<TimelineEvent, 'start' | 'end'>[], width: number): { center: number; zoom: number } {
  if (events.length === 0) return { center: absKey(cal, dayNumber(cal, { year: 1, month: 1, day: 1 }) + averageYearDays(cal) / 2), zoom: SCALE_ZOOM.months }
  const lo = Math.min(...events.map(e => e.start)), hi = Math.max(...events.map(e => e.end))
  const span = Math.max(hi - lo, 30)
  return { center: (lo + hi) / 2, zoom: clampZoom((Math.max(width, 200) * 0.7) / span) }
}

export function monthGrid(cal: Calendar, year: number, month: number): Cell[][] {
  const n = cal.weekdays.length
  const first = dayNumber(cal, { year, month, day: 1 })
  const lead = ((first % n) + n) % n
  const weeks = Math.ceil((lead + daysInMonth(cal, year, month)) / n)
  const rows: Cell[][] = []
  for (let w = 0; w < weeks; w++) {
    const row: Cell[] = []
    for (let i = 0; i < n; i++) {
      const local = first - lead + w * n + i
      const d = fromDayNumber(cal, local)
      row.push({ year: d.year, month: d.month, day: d.day, key: absKey(cal, local), inMonth: d.year === year && d.month === month })
    }
    rows.push(row)
  }
  return rows
}

export function shiftMonth(cal: Calendar, year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * cal.months.length + (month - 1) + delta
  return { year: Math.floor(total / cal.months.length), month: ((total % cal.months.length) + cal.months.length) % cal.months.length + 1 }
}

export const eventsOnDay = <T extends Pick<TimelineEvent, 'start' | 'end'>>(events: T[], dayKey: number): T[] => events.filter(e => e.start <= dayKey && dayKey <= e.end)

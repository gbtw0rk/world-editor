import { describe, it, expect } from 'vitest'
import { gregorian, dayNumber } from './data/calendar'
import type { Calendar } from './data/model'
import { assignLanes, currentScale, dateFromKey, eventsOnDay, fitView, formatDate, formatYear, keyAt, monthGrid, shiftMonth, ticksFor, xOf, zoomAround, MAX_ZOOM, MIN_ZOOM, clampZoom } from './timelineLayout'

const greg = gregorian('w')
const custom: Calendar = { ...greg, id: 'c', name: 'Десять месяцев', months: Array.from({ length: 10 }, (_, i) => ({ name: 'М' + (i + 1), days: 36 })), weekdays: ['А', 'Б', 'В', 'Г', 'Д'], leap: null, epochs: [{ name: 'Эра', abbr: 'э.', startYear: 100 }], anchorOffset: 1000 }

describe('форматирование дат', () => {
  it('год с эрой, точность определяет состав', () => {
    expect(formatYear(greg, 1520)).toBe('1520 н. э.')
    expect(formatYear(custom, 90)).toBe('90')
    expect(formatYear(custom, 105)).toBe('6 э.')
    expect(formatDate(greg, { calendarId: 'x', year: 1520, precision: 'year' })).toBe('1520 н. э.')
    expect(formatDate(greg, { calendarId: 'x', year: 1520, month: 3, precision: 'month' })).toBe('Март 1520 н. э.')
    expect(formatDate(greg, { calendarId: 'x', year: 1520, month: 3, day: 5, minutes: 605, precision: 'time' })).toBe('5 Март 1520 н. э., 10:05')
  })
  it('дата из ключа учитывает сдвиг календаря и точность', () => {
    const key = dayNumber(custom, { year: 12, month: 3, day: 7 }) + custom.anchorOffset
    expect(dateFromKey(custom, key, 'day')).toEqual({ calendarId: 'c', year: 12, month: 3, day: 7, precision: 'day' })
    expect(dateFromKey(custom, key + 0.6, 'month')).toEqual({ calendarId: 'c', year: 12, month: 3, precision: 'month' })
    expect(dateFromKey(custom, key, 'year')).toEqual({ calendarId: 'c', year: 12, precision: 'year' })
  })
})

describe('деления оси', () => {
  it('при мелком масштабе идут годы с шагом, при среднем месяцы, при крупном дни', () => {
    const from = dayNumber(greg, { year: 1000 }), to = dayNumber(greg, { year: 1075 })
    const years = ticksFor(greg, from, to, 0.05)
    expect(years.length).toBeGreaterThan(3); expect(years.length).toBeLessThan(40)
    const step = Number.parseInt(years[1].label) - Number.parseInt(years[0].label)
    expect(step * 0.05 * 365.2425).toBeGreaterThanOrEqual(90)
    const months = ticksFor(greg, dayNumber(greg, { year: 1500 }), dayNumber(greg, { year: 1502 }), 2)
    expect(months.map(t => t.label).slice(0, 2)).toEqual(['Январь', 'Февраль'])
    expect(months[0]).toMatchObject({ major: true, sub: '1500 н. э.' })
    const days = ticksFor(greg, dayNumber(greg, { year: 1500, month: 2, day: 27 }), dayNumber(greg, { year: 1500, month: 3, day: 3 }), 40)
    expect(days.map(t => t.label)).toEqual(['27', '28', '1', '2', '3'])
    expect(days[2]).toMatchObject({ major: true, sub: 'Март 1500 н. э.' })
  })
  it('пользовательский календарь: десять месяцев по 36 дней и сдвиг ключей', () => {
    const from = custom.anchorOffset + dayNumber(custom, { year: 5 }), to = from + 400
    const months = ticksFor(custom, from, to, 2)
    expect(months.slice(0, 3).map(t => t.label)).toEqual(['М1', 'М2', 'М3'])
    expect(months[1].key - months[0].key).toBe(36)
    expect(months.filter(t => t.major).length).toBe(2)
  })
})

describe('позиции, масштаб и размещение', () => {
  it('позиция и ключ взаимно обратны, масштаб вокруг курсора держит точку на месте', () => {
    expect(keyAt(xOf(500, 400, 2, 1000), 400, 2, 1000)).toBeCloseTo(500)
    const before = keyAt(300, 400, 2, 1000)
    const z = zoomAround(400, 2, 2, 300, 1000)
    expect(z.zoom).toBe(4)
    expect(keyAt(300, z.center, z.zoom, 1000)).toBeCloseTo(before)
    expect(zoomAround(0, MAX_ZOOM, 10, 0, 100).zoom).toBe(MAX_ZOOM)
    expect(clampZoom(0)).toBe(MIN_ZOOM)
    expect([currentScale(0.08), currentScale(2), currentScale(40)]).toEqual(['years', 'months', 'days'])
  })
  it('ряды не накладываются и освобождаются повторно', () => {
    const lanes = assignLanes([
      { id: 'a', start: 0, end: 0, labelDays: 10 }, { id: 'b', start: 5, end: 5, labelDays: 10 },
      { id: 'c', start: 20, end: 20, labelDays: 10 }, { id: 'p', start: 0, end: 100, labelDays: 10 },
    ], 1)
    expect(lanes.get('a')).toBe(0); expect(lanes.get('p')).toBe(1); expect(lanes.get('b')).toBe(2); expect(lanes.get('c')).toBe(0)
    expect(assignLanes([], 1).size).toBe(0)
  })
  it('вписывание: пустая хронология в первый год, события занимают 70% ширины', () => {
    expect(fitView(greg, [], 1000).zoom).toBe(2)
    const v = fitView(greg, [{ start: 0, end: 100 }, { start: 300, end: 400 }], 1000)
    expect(v.center).toBe(200)
    expect(v.zoom * 400).toBeCloseTo(700)
  })
})

describe('календарная сетка', () => {
  it('январь 2024 начинается с понедельника, февраль 2024 високосный', () => {
    const jan = monthGrid(greg, 2024, 1)
    expect(jan[0][0]).toMatchObject({ year: 2024, month: 1, day: 1, inMonth: true })
    expect(jan.length).toBe(5)
    const feb = monthGrid(greg, 2024, 2)
    expect(feb[0][3]).toMatchObject({ month: 2, day: 1, inMonth: true })
    expect(feb[0][2]).toMatchObject({ month: 1, day: 31, inMonth: false })
    expect(feb.flat().filter(c => c.inMonth).length).toBe(29)
    expect(jan.flat().every(c => Number.isInteger(c.key))).toBe(true)
  })
  it('пользовательский календарь: недели по пять дней, листание месяцев через границу года', () => {
    const grid = monthGrid(custom, 3, 1)
    expect(grid.every(r => r.length === 5)).toBe(true)
    expect(grid.flat().filter(c => c.inMonth).length).toBe(36)
    expect(grid[0][0].key).toBeLessThanOrEqual(dayNumber(custom, { year: 3, month: 1, day: 1 }) + custom.anchorOffset)
    expect(shiftMonth(custom, 3, 10, 1)).toEqual({ year: 4, month: 1 })
    expect(shiftMonth(custom, 3, 1, -1)).toEqual({ year: 2, month: 10 })
    expect(shiftMonth(greg, 2024, 12, 14)).toEqual({ year: 2026, month: 2 })
  })
  it('события в клетке дня включают периоды, проходящие через день', () => {
    const evs = [{ start: 10, end: 10 }, { start: 5, end: 12 }, { start: 11, end: 11 }]
    expect(eventsOnDay(evs, 10)).toEqual([evs[0], evs[1]])
    expect(eventsOnDay(evs, 13)).toEqual([])
  })
})

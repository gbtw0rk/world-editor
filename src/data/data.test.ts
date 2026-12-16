import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { gregorian, dayNumber, fromDayNumber, daysInYear, sortKey } from './calendar'
import { db } from './db'
import { itemsRepo, worldsRepo, exportWorld } from './repos'

describe('календарь', () => {
  const g = gregorian('w')
  it('високосные годы', () => { expect([daysInYear(g, 1900), daysInYear(g, 2000), daysInYear(g, 2024), daysInYear(g, 2023)]).toEqual([365, 366, 366, 365]) })
  it('1 марта 2000 на два дня позже 28 февраля', () => {
    expect(dayNumber(g, { year: 2000, month: 3, day: 1 }) - dayNumber(g, { year: 2000, month: 2, day: 28 })).toBe(2)
  })
  it('перевод туда и обратно', () => {
    for (const d of [{ year: 1, month: 1, day: 1 }, { year: 1610, month: 8, day: 13 }, { year: 2000, month: 2, day: 29 }, { year: 2024, month: 12, day: 31 }])
      expect(fromDayNumber(g, dayNumber(g, d))).toEqual(d)
  })
  it('своя привязка сдвигает ключ', () => { expect(sortKey({ ...g, anchorOffset: 100 }, { year: 1 })).toBe(100) })
  it('календарь с 13 месяцами', () => {
    const c = { ...g, leap: null, months: Array.from({ length: 13 }, (_, i) => ({ name: 'M' + i, days: 28 })) }
    expect(daysInYear(c, 5)).toBe(364); expect(fromDayNumber(c, 364)).toEqual({ year: 2, month: 1, day: 1 })
  })
})

describe('элементы мира', () => {
  beforeEach(async () => { await Promise.all(db.tables.map(t => t.clear())) })
  it('архив папки поднимает содержимое выше', async () => {
    const f = await itemsRepo.create('w', 'folder', 'Папка')
    const c = await itemsRepo.create('w', 'card', 'Карточка', f.id)
    await itemsRepo.archive(f.id)
    expect((await db.items.get(c.id))?.parentId).toBeNull()
    expect((await itemsRepo.listActive('w')).map(i => i.id)).toEqual([c.id])
    expect((await itemsRepo.listArchive('w')).map(i => i.id)).toEqual([f.id])
  })
  it('нельзя удалить навсегда вне архива, а из архива можно', async () => {
    const c = await itemsRepo.create('w', 'card', 'К')
    await expect(itemsRepo.deletePermanently(c.id)).rejects.toThrow()
    await itemsRepo.archive(c.id); await itemsRepo.deletePermanently(c.id)
    expect(await db.items.get(c.id)).toBeUndefined()
  })
  it('восстановление в корень, если родитель в архиве', async () => {
    const f = await itemsRepo.create('w', 'folder', 'П'); const c = await itemsRepo.create('w', 'card', 'К', f.id)
    await itemsRepo.archive(c.id); await itemsRepo.archive(f.id); await itemsRepo.restore(c.id)
    expect((await db.items.get(c.id))?.parentId).toBeNull()
  })
  it('нельзя вложить папку в саму себя', async () => {
    const a = await itemsRepo.create('w', 'folder', 'A'); const b = await itemsRepo.create('w', 'folder', 'B', a.id)
    await expect(itemsRepo.move(a.id, b.id)).rejects.toThrow()
  })
  it('мир создаётся с григорианским календарём и экспортируется', async () => {
    const w = await worldsRepo.create({ id: 'w1', name: 'М', genre: '', mood: '', purposes: [], start: '' })
    const ex = await exportWorld(w.id)
    expect(ex.calendars).toHaveLength(1); expect(ex.world?.mainCalendarId).toBe(w.mainCalendarId)
  })
})

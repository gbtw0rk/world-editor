import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from './db'
import { itemsRepo, worldsRepo } from './repos'
import { typesRepo } from './types.repo'
import { tagsRepo } from './tags.repo'
import { dayNumber } from './calendar'
import { normalizeDate } from './values'
import { applyFilter, createEvent, defaultSettings, deleteView, emptyFilter, ensureEventType, getSettings, listEvents, mainCalendar, saveSettings, saveView, setEventDate, setEventTags, setLinkedCards } from './timeline.repo'
import type { FDate } from './model'

beforeEach(async () => { await Promise.all(db.tables.map(t => t.clear())) })

async function setup() {
  const w = await worldsRepo.create({ id: 'w', name: 'Мир', genre: 'Фэнтези', mood: 'x', purposes: [], start: 'world' })
  const cal = await mainCalendar(w.id)
  const tl = await itemsRepo.create(w.id, 'timeline', 'Хроника')
  const d = (year: number, month?: number, day?: number, precision: FDate['precision'] = day ? 'day' : month ? 'month' : 'year'): FDate => ({ calendarId: cal.id, year, month, day, precision })
  return { w, cal, tl, d }
}

describe('нормализация даты', () => {
  it('точность отсекает лишнее, границы месяца и дня проверяются по календарю', async () => {
    const { cal } = await setup()
    expect(normalizeDate(cal, { calendarId: 'x', year: 1500, month: 5, day: 9, precision: 'year' })).toEqual({ calendarId: cal.id, year: 1500, precision: 'year' })
    expect(normalizeDate(cal, { calendarId: 'x', year: 1500, month: 5, day: 9, precision: 'month' })).toEqual({ calendarId: cal.id, year: 1500, month: 5, precision: 'month' })
    expect(() => normalizeDate(cal, { calendarId: 'x', year: 1500, month: 13, precision: 'month' })).toThrow('от 1 до 12')
    expect(() => normalizeDate(cal, { calendarId: 'x', year: 1900, month: 2, day: 29, precision: 'day' })).toThrow('от 1 до 28')
    expect(normalizeDate(cal, { calendarId: 'x', year: 2000, month: 2, day: 29, precision: 'day' }).day).toBe(29)
    expect(() => normalizeDate(cal, { calendarId: 'x', year: 1.5, precision: 'year' })).toThrow('целым')
    expect(() => normalizeDate(cal, { calendarId: 'x', year: 1500, month: 1, day: 1, minutes: 1440, precision: 'time' })).toThrow('вне суток')
    expect(normalizeDate(cal, { calendarId: 'x', year: 1500, month: 1, day: 1, minutes: 1439, precision: 'time' }).minutes).toBe(1439)
  })
})

describe('события и периоды', () => {
  it('создание добавляет тип «Событие» и дату один раз, события идут по порядку дат', async () => {
    const { w, d } = await setup()
    const before = (await typesRepo.listActive(w.id)).filter(t => t.name === 'Событие').length
    const a = await createEvent(w.id, { title: 'Коронация', date: d(1520, 3, 5) })
    const b = await createEvent(w.id, { date: d(1500) })
    const p = await createEvent(w.id, { title: 'Война', date: d(1510), endDate: d(1515) })
    expect((await typesRepo.listActive(w.id)).filter(t => t.name === 'Событие').length).toBe(before || 1)
    expect((await db.propertyDefs.toArray()).filter(x => x.name === 'Дата').length).toBe(1)
    const events = await listEvents(w.id)
    expect(events.map(e => [e.title, e.kind])).toEqual([['Новое событие', 'event'], ['Война', 'period'], ['Коронация', 'event']])
    expect(events[1].end).toBeGreaterThan(events[1].start)
    expect([a.id, b.id, p.id].sort()).toEqual(events.map(e => e.id).sort())
    expect((await ensureEventType(w.id)).typeId).toBe(a.typeId)
  })
  it('без типа «Событие» хронология создаёт его, удалённый тип возвращается при добавлении', async () => {
    const { w, d } = await setup()
    for (const t of (await typesRepo.listActive(w.id)).filter(t => t.name === 'Событие')) { await typesRepo.archive(t.id); await typesRepo.deletePermanently(t.id) }
    expect(await listEvents(w.id)).toEqual([])
    const ev = await createEvent(w.id, { title: 'После удаления', date: d(1) })
    expect((await listEvents(w.id)).map(e => e.id)).toEqual([ev.id])
  })
  it('подтипы типа «Событие» тоже показываются, карточки других типов и архив нет', async () => {
    const { w, d } = await setup()
    const ev = await createEvent(w.id, { title: 'Битва', date: d(100, 1, 1) })
    const parent = (await typesRepo.listActive(w.id)).find(t => t.name === 'Событие')!
    const sub = await typesRepo.create(w.id, 'Сражение', parent.id)
    const sub2 = await itemsRepo.create(w.id, 'card', 'Сражение у реки', null, { typeId: sub.id })
    const other = await itemsRepo.create(w.id, 'card', 'Не событие', null, {})
    const dateDef = (await db.propertyDefs.toArray()).find(x => x.name === 'Дата')!
    await itemsRepo.update(sub2.id, { props: { [dateDef.id]: (await db.items.get(ev.id))!.props[dateDef.id] } })
    expect((await listEvents(w.id)).map(e => e.title).sort()).toEqual(['Битва', 'Сражение у реки'])
    await itemsRepo.archive(ev.id)
    expect((await listEvents(w.id)).map(e => e.title)).toEqual(['Сражение у реки'])
    expect(other.id).toBeTruthy()
  })
  it('изменение даты проверяется и пересчитывает ключи, период может стать событием', async () => {
    const { w, d, cal } = await setup()
    const ev = await createEvent(w.id, { title: 'Поход', date: d(1500, 1, 1), endDate: d(1500, 1, 10) })
    expect((await listEvents(w.id))[0].kind).toBe('period')
    await expect(setEventDate(ev.id, d(1500, 2, 30), undefined)).rejects.toThrow('от 1 до 28')
    await expect(setEventDate(ev.id, d(1500, 1, 10), d(1500, 1, 1))).rejects.toThrow('Конец периода раньше начала')
    await setEventDate(ev.id, d(1501, 6, 15))
    const [e] = await listEvents(w.id)
    expect(e.kind).toBe('event'); expect(e.start).toBe(dayNumber(cal, { year: 1501, month: 6, day: 15 }) + cal.anchorOffset)
    await expect(setEventDate('нет', d(1))).rejects.toThrow('Событие не найдено')
    await expect(createEvent(w.id, { date: { ...d(1), calendarId: 'нет' } })).rejects.toThrow('Календарь не найден')
  })
  it('календарь пользователя: даты считаются по его месяцам и сдвигу', async () => {
    const { w, cal } = await setup()
    const custom = { ...cal, id: 'cc', name: 'Свой', months: [{ name: 'Первый', days: 40 }, { name: 'Второй', days: 40 }], leap: null, anchorOffset: 500 }
    await db.calendars.add(custom)
    const ev = await createEvent(w.id, { title: 'Свой день', date: { calendarId: 'cc', year: 3, month: 2, day: 40, precision: 'day' } })
    const [e] = await listEvents(w.id)
    expect(e.id).toBe(ev.id)
    expect(e.start).toBe(2 * 80 + 40 + 39 + 500)
    await expect(setEventDate(ev.id, { calendarId: 'cc', year: 3, month: 2, day: 41, precision: 'day' })).rejects.toThrow('от 1 до 40')
  })
})

describe('теги, связанные карточки, фильтры и виды', () => {
  it('теги находятся без учёта регистра, переименование и удаление чистят связи', async () => {
    const { w, d } = await setup()
    const ev = await createEvent(w.id, { date: d(1) })
    const a = await tagsRepo.findOrCreate(w.id, ' Война ')
    expect((await tagsRepo.findOrCreate(w.id, 'война')).id).toBe(a.id)
    const b = await tagsRepo.findOrCreate(w.id, 'Мир')
    await setEventTags(ev.id, [a.id, b.id, a.id, 'нет'])
    expect((await listEvents(w.id))[0].tagIds.sort()).toEqual([a.id, b.id].sort())
    await expect(tagsRepo.rename(b.id, 'ВОЙНА')).rejects.toThrow('уже есть')
    await tagsRepo.rename(b.id, 'Перемирие')
    await tagsRepo.remove(a.id)
    expect((await listEvents(w.id))[0].tagIds).toEqual([b.id])
    await expect(tagsRepo.findOrCreate(w.id, '  ')).rejects.toThrow('не может быть пустым')
    await expect(setEventTags('нет', [])).rejects.toThrow('Событие не найдено')
  })
  it('связанные карточки: свойство создаётся один раз, лишнее отбрасывается', async () => {
    const { w, d } = await setup()
    const ev = await createEvent(w.id, { date: d(1) }), ev2 = await createEvent(w.id, { date: d(2) })
    const hero = await itemsRepo.create(w.id, 'card', 'Арен'), gone = await itemsRepo.create(w.id, 'card', 'Старый')
    await itemsRepo.archive(gone.id)
    await setLinkedCards(ev.id, [hero.id, hero.id, gone.id, ev.id, 'нет'])
    await setLinkedCards(ev2.id, [hero.id])
    const events = await listEvents(w.id)
    expect(events.find(e => e.id === ev.id)!.linked).toEqual([hero.id])
    expect(events.find(e => e.id === ev2.id)!.linked).toEqual([hero.id])
    expect((await db.propertyDefs.toArray()).filter(x => x.name === 'Связанные карточки').length).toBe(1)
    await setLinkedCards(ev.id, [])
    expect((await listEvents(w.id)).find(e => e.id === ev.id)!.linked).toEqual([])
  })
  it('фильтр по виду и по тегам и сохранённые виды', async () => {
    const { w, d, tl } = await setup()
    const e1 = await createEvent(w.id, { title: 'Событие А', date: d(1) }), e2 = await createEvent(w.id, { title: 'Период Б', date: d(2), endDate: d(3) }), e3 = await createEvent(w.id, { title: 'Событие В', date: d(4) })
    const war = await tagsRepo.findOrCreate(w.id, 'Война')
    await setEventTags(e1.id, [war.id]); await setEventTags(e2.id, [war.id])
    const events = await listEvents(w.id)
    const titles = (f: Parameters<typeof applyFilter>[1]) => applyFilter(events, f).map(e => e.title)
    expect(titles(emptyFilter())).toEqual(['Событие А', 'Период Б', 'Событие В'])
    expect(titles({ kinds: ['period'], tagIds: [] })).toEqual(['Период Б'])
    expect(titles({ kinds: [], tagIds: [war.id] })).toEqual(['Событие А', 'Период Б'])
    expect(titles({ kinds: ['event'], tagIds: [war.id] })).toEqual(['Событие А'])
    expect(e3.id).toBeTruthy()
    const view = await saveView(tl.id, ' Войны ', { kinds: ['period'], tagIds: [war.id] })
    expect((await getSettings(tl.id)).views).toEqual([{ id: view.id, name: 'Войны', filter: { kinds: ['period'], tagIds: [war.id] } }])
    await expect(saveView(tl.id, ' ', emptyFilter())).rejects.toThrow('не может быть пустым')
    await deleteView(tl.id, view.id)
    expect((await getSettings(tl.id)).views).toEqual([])
  })
})

describe('настройки хронологии', () => {
  it('по умолчанию шкала, значения сохраняются частично, мусор отбрасывается', async () => {
    const { tl, w } = await setup()
    expect(await getSettings(tl.id)).toEqual(defaultSettings())
    await saveSettings(tl.id, { center: 12.5, zoom: 2 })
    await saveSettings(tl.id, { mode: 'month', month: { year: 1500, month: 3 } })
    expect(await getSettings(tl.id)).toMatchObject({ mode: 'month', center: 12.5, zoom: 2, month: { year: 1500, month: 3 } })
    await db.itemData.put({ itemId: tl.id, data: { mode: 'что-то', center: 'x', filter: { kinds: ['event', 'мусор'], tagIds: [1, 't'] }, views: [{ id: 1 }, { id: 'v', name: 'В', filter: null }] } })
    expect(await getSettings(tl.id)).toEqual({ mode: 'axis', center: undefined, zoom: undefined, month: undefined, filter: { kinds: ['event'], tagIds: ['t'] }, views: [{ id: 'v', name: 'В', filter: { kinds: [], tagIds: [] } }] })
    const folder = await itemsRepo.create(w.id, 'folder', 'П')
    await expect(saveSettings(folder.id, { zoom: 1 })).rejects.toThrow('Хронология не найдена')
  })
})

import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from './db'
import { itemsRepo, worldsRepo } from './repos'
import { typesRepo } from './types.repo'
import { propsRepo } from './props.repo'
import { seedStandardTypes, STANDARD_TYPES } from './seed'
import { resolveTypeProps, splitProps } from './resolve'
import { makeDateValue, isDateValue } from './values'
import { gregorian } from './calendar'

const W = 'w'
beforeEach(async () => { await Promise.all(db.tables.map(t => t.clear())) })

describe('наследование свойств', () => {
  it('свойства категории наследуются подтипом, свои идут после, переопределения не меняют тип значения', async () => {
    const cat = await typesRepo.create(W, 'Персонаж'); const sub = await typesRepo.create(W, 'Герой', cat.id)
    const age = await propsRepo.create(W, { name: 'Возраст', type: 'number', config: { min: 0 }, scope: 'global' })
    await propsRepo.attach(cat.id, age.id)
    const motto = await propsRepo.create(W, { name: 'Девиз', type: 'text', scope: 'type', ownerTypeId: sub.id })
    await propsRepo.attach(sub.id, age.id)
    await propsRepo.setOverrides(sub.id, age.id, { min: 10 })
    const r = resolveTypeProps(sub.id, await typesRepo.listActive(W), await propsRepo.listActive(W), await db.typeProps.toArray())
    expect(r.map(x => x.def.name)).toEqual(['Возраст', 'Девиз'])
    expect(r[0].config.min).toBe(10); expect(r[0].def.type).toBe('number'); expect(r[0].inheritedFrom).toBe(cat.id)
    expect(r[1].def.id).toBe(motto.id)
    await expect(propsRepo.setOverrides(sub.id, age.id, { type: 'text' })).rejects.toThrow()
  })
  it('у родителя нет свойств подтипа', async () => {
    const cat = await typesRepo.create(W, 'К'); const sub = await typesRepo.create(W, 'П', cat.id)
    await propsRepo.create(W, { name: 'Своё', type: 'text', scope: 'type', ownerTypeId: sub.id })
    expect(resolveTypeProps(cat.id, await typesRepo.listActive(W), await propsRepo.listActive(W), await db.typeProps.toArray())).toEqual([])
  })
  it('глубина типов в данных не ограничена', async () => {
    let parent: string | null = null; let last = ''
    for (let i = 0; i < 5; i++) { const t = await typesRepo.create(W, 'Т' + i, parent); parent = t.id; last = t.id }
    const p = await propsRepo.create(W, { name: 'Корневое', type: 'text', scope: 'global' })
    await propsRepo.attach((await typesRepo.listActive(W)).find(t => t.name === 'Т0')!.id, p.id)
    expect(resolveTypeProps(last, await typesRepo.listActive(W), await propsRepo.listActive(W), await db.typeProps.toArray())).toHaveLength(1)
  })
  it('цикл в родителях не зацикливает разбор', () => {
    const t = (id: string, parentId: string | null) => ({ id, worldId: W, parentId, name: id, createdAt: 0, updatedAt: 0 })
    expect(resolveTypeProps('a', [t('a', 'b'), t('b', 'a')], [], [])).toEqual([])
  })
})

describe('смена типа карточки', () => {
  it('значения чужих свойств скрываются и возвращаются при возврате к старому типу', async () => {
    const a = await typesRepo.create(W, 'А'); const b = await typesRepo.create(W, 'Б')
    const pa = await propsRepo.create(W, { name: 'Только А', type: 'text', scope: 'type', ownerTypeId: a.id })
    const c = await itemsRepo.create(W, 'card', 'К', null, { typeId: a.id, props: { [pa.id]: 'значение' } })
    const resolve = async (typeId: string) => resolveTypeProps(typeId, await typesRepo.listActive(W), await propsRepo.listActive(W), await db.typeProps.toArray())
    await itemsRepo.update(c.id, { typeId: b.id })
    const sb = splitProps((await db.items.get(c.id))!.props, await resolve(b.id))
    expect(sb.visible).toEqual({}); expect(sb.hidden).toEqual({ [pa.id]: 'значение' })
    await itemsRepo.update(c.id, { typeId: a.id })
    expect(splitProps((await db.items.get(c.id))!.props, await resolve(a.id)).visible).toEqual({ [pa.id]: 'значение' })
  })
})

describe('удаление типа', () => {
  it('карточки переносятся в другой тип, подтипы поднимаются, карточки не удаляются', async () => {
    const root = await typesRepo.create(W, 'Корень'); const mid = await typesRepo.create(W, 'Середина', root.id)
    const leaf = await typesRepo.create(W, 'Лист', mid.id); const other = await typesRepo.create(W, 'Другой')
    const c = await itemsRepo.create(W, 'card', 'К', null, { typeId: mid.id })
    expect(await typesRepo.impact(mid.id)).toMatchObject({ cards: 1, subtypes: 1 })
    await typesRepo.archive(mid.id, { moveCardsTo: other.id })
    expect((await db.items.get(c.id))?.typeId).toBe(other.id)
    expect((await db.cardTypes.get(leaf.id))?.parentId).toBe(root.id)
    expect((await typesRepo.listActive(W)).map(t => t.name).sort()).toEqual(['Другой', 'Корень', 'Лист'])
  })
  it('без переноса карточки остаются без типа', async () => {
    const t = await typesRepo.create(W, 'Т'); const c = await itemsRepo.create(W, 'card', 'К', null, { typeId: t.id })
    await typesRepo.archive(t.id)
    expect((await db.items.get(c.id))?.typeId).toBeUndefined(); expect(await db.items.get(c.id)).toBeDefined()
  })
  it('нельзя перенести в архивный тип или в сам себя', async () => {
    const a = await typesRepo.create(W, 'А'); const b = await typesRepo.create(W, 'Б'); await typesRepo.archive(b.id)
    await expect(typesRepo.archive(a.id, { moveCardsTo: b.id })).rejects.toThrow()
    await expect(typesRepo.archive(a.id, { moveCardsTo: a.id })).rejects.toThrow()
  })
  it('окончательное удаление только из архива и чистит локальные свойства, значения и допустимые стороны отношений', async () => {
    const t = await typesRepo.create(W, 'Т'); const p = await propsRepo.create(W, { name: 'Л', type: 'text', scope: 'type', ownerTypeId: t.id })
    const c = await itemsRepo.create(W, 'card', 'К', null, { typeId: t.id, props: { [p.id]: 'x' } })
    await db.relationTypes.add({ id: 'r', worldId: W, name: 'Р', directed: true, validation: 'warn', allowedFrom: [t.id], createdAt: 0, updatedAt: 0 })
    await expect(typesRepo.deletePermanently(t.id)).rejects.toThrow()
    await typesRepo.archive(t.id); await typesRepo.deletePermanently(t.id)
    expect(await db.cardTypes.get(t.id)).toBeUndefined(); expect(await db.propertyDefs.get(p.id)).toBeUndefined()
    expect((await db.items.get(c.id))?.props).toEqual({}); expect((await db.relationTypes.get('r'))?.allowedFrom).toEqual([])
  })
  it('нельзя вложить тип в самого себя', async () => {
    const a = await typesRepo.create(W, 'А'); const b = await typesRepo.create(W, 'Б', a.id)
    await expect(typesRepo.move(a.id, b.id)).rejects.toThrow()
  })
  it('восстановление в корень, если родитель в архиве', async () => {
    const a = await typesRepo.create(W, 'А'); const b = await typesRepo.create(W, 'Б', a.id)
    await typesRepo.archive(b.id); await typesRepo.archive(a.id); await typesRepo.restore(b.id)
    expect((await db.cardTypes.get(b.id))?.parentId).toBeNull()
  })
})

describe('удаление свойства', () => {
  it('usage показывает типы и карточки; архив скрывает свойство, но хранит значения; окончательное удаление чистит', async () => {
    const t = await typesRepo.create(W, 'Т'); const p = await propsRepo.create(W, { name: 'П', type: 'text', scope: 'global' })
    await propsRepo.attach(t.id, p.id)
    const c = await itemsRepo.create(W, 'card', 'К', null, { typeId: t.id, props: { [p.id]: 'v' } })
    expect(await propsRepo.usage(p.id)).toEqual({ types: [t.id], cards: 1 })
    await propsRepo.archive(p.id)
    expect(resolveTypeProps(t.id, await typesRepo.listActive(W), await propsRepo.listActive(W), await db.typeProps.toArray())).toEqual([])
    expect((await db.items.get(c.id))?.props[p.id]).toBe('v')
    await propsRepo.restore(p.id)
    expect(resolveTypeProps(t.id, await typesRepo.listActive(W), await propsRepo.listActive(W), await db.typeProps.toArray())).toHaveLength(1)
    await propsRepo.archive(p.id); await propsRepo.deletePermanently(p.id)
    expect((await db.items.get(c.id))?.props).toEqual({}); expect(await db.typeProps.count()).toBe(0)
  })
  it('нельзя удалить навсегда вне архива', async () => {
    const p = await propsRepo.create(W, { name: 'П', type: 'text', scope: 'global' })
    await expect(propsRepo.deletePermanently(p.id)).rejects.toThrow()
  })
  it('тип значения нельзя менять, пока свойство заполнено', async () => {
    const p = await propsRepo.create(W, { name: 'П', type: 'text', scope: 'global' })
    await propsRepo.update(p.id, { type: 'longtext' }) // пока не заполнено, можно
    await itemsRepo.create(W, 'card', 'К', null, { props: { [p.id]: 'v' } })
    await expect(propsRepo.update(p.id, { type: 'number' })).rejects.toThrow()
  })
  it('локальное свойство требует тип-владельца', async () => {
    await expect(propsRepo.create(W, { name: 'П', type: 'text', scope: 'type' })).rejects.toThrow()
  })
})

describe('значение «Дата»', () => {
  it('хранит дату, ключ и период; конец раньше начала запрещён', () => {
    const g = gregorian(W)
    const v = makeDateValue(g, { calendarId: g.id, year: 2000, month: 3, day: 1, precision: 'day' }, { calendarId: g.id, year: 2000, month: 3, day: 5, precision: 'day' })
    expect(isDateValue(v)).toBe(true); expect(v.endKey! - v.key).toBe(4)
    expect(() => makeDateValue(g, { calendarId: g.id, year: 5, precision: 'year' }, { calendarId: g.id, year: 4, precision: 'year' })).toThrow()
  })
  it('привязка календаря сдвигает ключ', () => {
    const g = { ...gregorian(W), anchorOffset: 100 }
    expect(makeDateValue(g, { calendarId: g.id, year: 1, precision: 'year' }).key).toBe(100)
  })
})

describe('начальные типы', () => {
  it('создаются с миром, подтипы в нужных категориях, у «События» есть «Дата»', async () => {
    const w = await worldsRepo.create({ id: 'w1', name: 'М', genre: '', mood: '', purposes: [], start: '' })
    const types = await typesRepo.listActive('w1')
    expect(types.filter(t => !t.parentId)).toHaveLength(STANDARD_TYPES.length)
    const lore = types.find(t => t.name === 'Лор')!
    expect(types.filter(t => t.parentId === lore.id).map(t => t.name)).toEqual(['Легенда', 'Система магии', 'Религия', 'История'])
    const ev = types.find(t => t.name === 'Событие')!
    expect(resolveTypeProps(ev.id, types, await propsRepo.listActive('w1'), await db.typeProps.toArray()).map(r => r.def.type)).toEqual(['date'])
    expect(w.typesSeededAt).toBeTypeOf('number')
  })
  it('повторный засев ничего не добавляет, даже если типы удалены', async () => {
    await worldsRepo.create({ id: 'w2', name: 'М', genre: '', mood: '', purposes: [], start: '' })
    const first = await typesRepo.listActive('w2')
    for (const t of first) await typesRepo.archive(t.id)
    expect(await seedStandardTypes('w2')).toBe(false)
    expect(await typesRepo.listActive('w2')).toEqual([])
  })
  it('старый мир без флага получает типы при открытии', async () => {
    await db.worlds.add({ id: 'old', name: 'Старый', genre: '', mood: '', purposes: [], start: '', mainCalendarId: 'c', createdAt: 1, updatedAt: 1 })
    expect(await seedStandardTypes('old')).toBe(true)
    expect((await typesRepo.listActive('old')).length).toBeGreaterThan(8)
  })
})

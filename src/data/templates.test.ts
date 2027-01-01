import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from './db'
import { itemsRepo } from './repos'
import { typesRepo } from './types.repo'
import { propsRepo } from './props.repo'
import { templatesRepo, pickDefaultTemplate } from './templates.repo'
import { cardRepo } from './card.repo'
import { resolveTypeProps } from './resolve'

const W = 'w'
beforeEach(async () => { await Promise.all(db.tables.map(t => t.clear())) })

describe('шаблоны типа', () => {
  it('первый шаблон типа становится основным, основной можно переназначить', async () => {
    const t = await typesRepo.create(W, 'Персонаж')
    const a = await templatesRepo.create(W, t.id, ' Герой ', [{ kind: 'note', title: ' Биография ' }])
    const b = await templatesRepo.create(W, t.id, 'NPC')
    expect(a).toMatchObject({ name: 'Герой', isDefault: true, mode: 'free' })
    expect(a.layout.blocks).toEqual([{ kind: 'note', title: 'Биография' }])
    expect(b.isDefault).toBeUndefined()
    await templatesRepo.setDefault(b.id)
    const all = await db.templates.toArray()
    expect(all.filter(x => x.isDefault).map(x => x.name)).toEqual(['NPC'])
  })
  it('пустое название и недопустимые блоки отклоняются', async () => {
    const t = await typesRepo.create(W, 'Лор')
    await expect(templatesRepo.create(W, t.id, '   ')).rejects.toThrow('не может быть пустым')
    await expect(templatesRepo.create(W, t.id, 'X', [{ kind: 'text', title: '' }])).rejects.toThrow('нельзя использовать')
    await expect(templatesRepo.create(W, 'нет', 'X')).rejects.toThrow('Тип не найден')
    const ok = await templatesRepo.create(W, t.id, 'Ок')
    await expect(templatesRepo.update(ok.id, { name: ' ' })).rejects.toThrow()
    await templatesRepo.update(ok.id, { name: 'Новое', layout: { blocks: [{ kind: 'map', title: 'Земли' }, { kind: 'tree', title: '' }] } })
    expect(await db.templates.get(ok.id)).toMatchObject({ name: 'Новое', layout: { blocks: [{ kind: 'map', title: 'Земли' }, { kind: 'tree', title: '' }] } })
  })
  it('архив основного шаблона передаёт роль другому, восстановление возвращает роль при её отсутствии', async () => {
    const t = await typesRepo.create(W, 'Фракция')
    const a = await templatesRepo.create(W, t.id, 'A'), b = await templatesRepo.create(W, t.id, 'B')
    await templatesRepo.archive(a.id)
    expect((await db.templates.get(a.id))!.isDefault).toBeUndefined()
    expect((await db.templates.get(a.id))!.archivedAt).toBeTruthy()
    expect((await db.templates.get(b.id))!.isDefault).toBe(true)
    await templatesRepo.restore(a.id)
    expect((await db.templates.get(a.id))!.isDefault).toBeUndefined()
    await templatesRepo.archive(b.id); await templatesRepo.archive(a.id)
    await templatesRepo.restore(a.id)
    expect((await db.templates.get(a.id))!.isDefault).toBe(true)
    await expect(templatesRepo.deletePermanently(a.id)).rejects.toThrow('в архив')
    await templatesRepo.deletePermanently(b.id)
    expect(await db.templates.get(b.id)).toBeUndefined()
    await expect(templatesRepo.setDefault(b.id)).rejects.toThrow('не найден')
  })
  it('подтип без своих шаблонов использует основной шаблон ближайшего предка', async () => {
    const cat = await typesRepo.create(W, 'Персонаж'), sub = await typesRepo.create(W, 'Герой', cat.id), other = await typesRepo.create(W, 'Предмет')
    const parentTpl = await templatesRepo.create(W, cat.id, 'Общий')
    const types = await typesRepo.listActive(W)
    expect(pickDefaultTemplate(sub.id, types, await templatesRepo.listActive(W))!.id).toBe(parentTpl.id)
    expect(pickDefaultTemplate(other.id, types, await templatesRepo.listActive(W))).toBeUndefined()
    const own = await templatesRepo.create(W, sub.id, 'Свой')
    expect(pickDefaultTemplate(sub.id, types, await templatesRepo.listActive(W))!.id).toBe(own.id)
    await templatesRepo.archive(own.id)
    expect(pickDefaultTemplate(sub.id, types, await templatesRepo.listActive(W))!.id).toBe(parentTpl.id)
  })
  it('окончательное удаление типа убирает его шаблоны', async () => {
    const t = await typesRepo.create(W, 'Вид')
    await templatesRepo.create(W, t.id, 'Шаблон')
    await typesRepo.archive(t.id)
    await typesRepo.deletePermanently(t.id)
    expect(await db.templates.count()).toBe(0)
  })
})

describe('применение шаблона к карточке', () => {
  it('новая карточка получает блоки основного шаблона своего типа', async () => {
    const cat = await typesRepo.create(W, 'Персонаж'), sub = await typesRepo.create(W, 'Герой', cat.id)
    await templatesRepo.create(W, cat.id, 'Общий', [{ kind: 'note', title: 'Заметки' }, { kind: 'map', title: 'Путь' }])
    const c = await cardRepo.create(W, 'Арен', sub.id)
    const blocks = (await cardRepo.getLayout(c.id)).blocks
    expect(blocks.map(b => [b.kind, b.title])).toEqual([['note', 'Заметки'], ['map', 'Путь']])
    expect(blocks[0].text).toBe('')
    expect(new Set(blocks.map(b => b.id)).size).toBe(2)
    const bare = await cardRepo.create(W, 'Без типа')
    expect((await cardRepo.getLayout(bare.id)).blocks).toEqual([])
  })
  it('изменение шаблона не меняет созданные карточки, ручное применение добавляет блоки в конец', async () => {
    const t = await typesRepo.create(W, 'Лор')
    const tpl = await templatesRepo.create(W, t.id, 'Лор', [{ kind: 'note', title: 'Суть' }])
    const c = await cardRepo.create(W, 'Миф', t.id)
    await templatesRepo.update(tpl.id, { layout: { blocks: [{ kind: 'canvas', title: 'Схема' }] } })
    expect((await cardRepo.getLayout(c.id)).blocks.map(b => b.title)).toEqual(['Суть'])
    expect(await cardRepo.applyTemplate(c.id, tpl.id)).toBe(1)
    expect((await cardRepo.getLayout(c.id)).blocks.map(b => b.title)).toEqual(['Суть', 'Схема'])
    await templatesRepo.archive(tpl.id)
    await expect(cardRepo.applyTemplate(c.id, tpl.id)).rejects.toThrow('Шаблон не найден')
    const folder = await itemsRepo.create(W, 'folder', 'П')
    await expect(cardRepo.applyTemplate(folder.id, tpl.id)).rejects.toThrow('Карточка не найдена')
  })
})

describe('переопределения и порядок свойств', () => {
  it('подтип может переопределить унаследованное свойство, сброс возвращает исходные настройки', async () => {
    const cat = await typesRepo.create(W, 'Персонаж'), sub = await typesRepo.create(W, 'Маг', cat.id)
    const rank = await propsRepo.create(W, { name: 'Ранг', type: 'select', config: { options: ['А', 'Б'] }, scope: 'type', ownerTypeId: cat.id })
    await propsRepo.setOverrides(sub.id, rank.id, { options: ['Адепт', 'Мастер'] })
    const load = async () => resolveTypeProps(sub.id, await typesRepo.listActive(W), await propsRepo.listActive(W), await db.typeProps.toArray())
    let r = await load()
    expect(r).toHaveLength(1)
    expect(r[0].config.options).toEqual(['Адепт', 'Мастер']); expect(r[0].inheritedFrom).toBe(cat.id)
    expect((await propsRepo.listActive(W))[0].config.options).toEqual(['А', 'Б'])
    await propsRepo.setOverrides(sub.id, rank.id, {})
    r = await load()
    expect(r[0].config.options).toEqual(['А', 'Б'])
    await expect(propsRepo.setOverrides(sub.id, 'нет', { min: 1 })).rejects.toThrow('не найдено')
  })
  it('порядок собственных свойств типа меняется', async () => {
    const t = await typesRepo.create(W, 'Предмет')
    const a = await propsRepo.create(W, { name: 'А', type: 'text', scope: 'type', ownerTypeId: t.id })
    const b = await propsRepo.create(W, { name: 'Б', type: 'text', scope: 'type', ownerTypeId: t.id })
    const c = await propsRepo.create(W, { name: 'В', type: 'text', scope: 'type', ownerTypeId: t.id })
    await propsRepo.reorder(t.id, [c.id, a.id, b.id])
    const r = resolveTypeProps(t.id, await typesRepo.listActive(W), await propsRepo.listActive(W), await db.typeProps.toArray())
    expect(r.map(x => x.def.name)).toEqual(['В', 'А', 'Б'])
  })
})

import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { db } from './db'
import { itemsRepo, worldsRepo, exportWorld } from './repos'
import { typesRepo } from './types.repo'
import { propsRepo } from './props.repo'
import { templatesRepo } from './templates.repo'
import { mediaRepo } from './media.repo'
import { cardRepo } from './card.repo'
import { fitCrop } from './crop'
import { exportWorldZip, importWorld } from './backup'
import { checkWorld } from './integrity'

beforeEach(async () => { await Promise.all(db.tables.map(t => t.clear())) })

const png = (b: number[], name = 'a.png') => new File([new Uint8Array(b)], name, { type: 'image/png' })
const bytes = async (b: Blob) => [...new Uint8Array(await b.arrayBuffer())]

async function build() {
  const w = await worldsRepo.create({ id: 'w', name: 'Мир', genre: 'Фэнтези', mood: 'x', purposes: [], start: 'world' })
  const hero = (await typesRepo.listActive(w.id)).find(t => t.name === 'Герой')!
  const friends = await propsRepo.create(w.id, { name: 'Друзья', type: 'links', scope: 'type', ownerTypeId: hero.id })
  const rank = await propsRepo.create(w.id, { name: 'Ранг', type: 'select', config: { options: ['А', 'Б'] }, scope: 'type', ownerTypeId: hero.id })
  await templatesRepo.create(w.id, hero.id, 'Главный', [{ kind: 'note', title: 'Био' }, { kind: 'map', title: 'Путь' }])
  const media = await mediaRepo.add(w.id, png([1, 2, 3, 4]))
  const a = await cardRepo.create(w.id, 'Арен', hero.id), b = await cardRepo.create(w.id, 'Бран', hero.id)
  await cardRepo.setCover(a.id, media.id, fitCrop('4:3', 400, 300))
  await itemsRepo.update(a.id, { props: { [friends.id]: [b.id], [rank.id]: 'А' }, aliases: ['Ворон'] })
  const map = await itemsRepo.create(w.id, 'map', 'Север')
  const mapBlock = (await cardRepo.getLayout(a.id)).blocks.find(x => x.kind === 'map')!
  await cardRepo.linkBlock(a.id, mapBlock.id, map.id)
  const doc = await itemsRepo.create(w.id, 'document', 'Хроника')
  await itemsRepo.update(doc.id, { content: { type: 'doc', content: [{ type: 'mention', attrs: { id: a.id } }] } })
  const t = Date.now()
  await db.relationTypes.add({ id: 'rt1x', worldId: w.id, name: 'Друг', directed: false, validation: 'warn', createdAt: t, updatedAt: t })
  await db.relations.add({ id: 'rel1x', worldId: w.id, typeId: 'rt1x', fromId: a.id, toId: b.id, createdAt: t, updatedAt: t })
  await db.tags.add({ id: 'tag1x', worldId: w.id, name: 'Север', createdAt: t, updatedAt: t })
  await db.itemTags.add({ itemId: a.id, tagId: 'tag1x' })
  return { w, a, b, map, doc, media }
}

const stable = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => k === 'exportedAt' ? 0 : v))

describe('экспорт и импорт ZIP', () => {
  it('полный круг с теми же идентификаторами возвращает мир без потерь', async () => {
    await build()
    const before = stable(await exportWorld('w'))
    const zipped = await exportWorldZip('w')
    await Promise.all(db.tables.map(t => t.clear()))
    const res = await importWorld(zipped, { keepIds: true })
    expect(res).toMatchObject({ worldId: 'w', warnings: [], problems: [] })
    const after = stable(await exportWorld('w'))
    after.world.updatedAt = before.world.updatedAt
    expect(after).toEqual(before)
    expect(await bytes((await db.media.toArray())[0].blob)).toEqual([1, 2, 3, 4])
  })
  it('импорт рядом с оригиналом создаёт копию с новыми идентификаторами и целыми ссылками', async () => {
    const { w, a } = await build()
    const originalBefore = stable(await exportWorld(w.id))
    const res = await importWorld(await exportWorldZip(w.id))
    expect(res.worldId).not.toBe('w')
    expect(res.name).toBe('Мир (копия)')
    expect(res.warnings).toEqual([]); expect(res.problems).toEqual([])
    const originalAfter = stable(await exportWorld(w.id))
    expect(originalAfter).toEqual(originalBefore)

    const copy = await db.items.where('worldId').equals(res.worldId).toArray()
    const oldIds = new Set((await db.items.where('worldId').equals('w').toArray()).map(i => i.id))
    expect(copy).toHaveLength(oldIds.size)
    expect(copy.some(i => oldIds.has(i.id))).toBe(false)
    const a2 = copy.find(i => i.title === 'Арен')!, b2 = copy.find(i => i.title === 'Бран')!, map2 = copy.find(i => i.title === 'Север')!, doc2 = copy.find(i => i.title === 'Хроника')!
    expect(a2.id).not.toBe(a.id)
    expect(Object.values(a2.props).find(v => Array.isArray(v))).toEqual([b2.id])
    const defs2 = await db.propertyDefs.where('worldId').equals(res.worldId).toArray()
    expect(defs2.length).toBeGreaterThan(0)
    expect(Object.keys(a2.props).every(k => defs2.some(d => d.id === k))).toBe(true)
    expect((await db.propertyDefs.where('worldId').equals('w').toArray()).some(d => defs2.some(x => x.id === d.id))).toBe(false)
    expect((doc2.content as { content: { attrs: { id: string } }[] }).content[0].attrs.id).toBe(a2.id)
    expect((await cardRepo.getLayout(a2.id)).blocks.find(x => x.kind === 'map')!.refId).toBe(map2.id)
    const rel = (await db.relations.where('worldId').equals(res.worldId).toArray())[0]
    expect([rel.fromId, rel.toId]).toEqual([a2.id, b2.id])
    const media2 = (await db.media.where('worldId').equals(res.worldId).toArray())[0]
    expect(a2.coverMediaId).toBe(media2.id)
    expect(await bytes(media2.blob)).toEqual([1, 2, 3, 4])
    expect((await db.worlds.get(res.worldId))!.mainCalendarId).not.toBe((await db.worlds.get('w'))!.mainCalendarId)
    expect(await checkWorld(res.worldId)).toEqual([])
  })
  it('JSON без файлов импортируется, обложки без файлов очищаются с предупреждением', async () => {
    await build()
    const json = new Blob([JSON.stringify(await exportWorld('w'))], { type: 'application/json' })
    const res = await importWorld(json)
    expect(res.warnings).toEqual(['Нет файла «a.png»'])
    expect(res.problems).toEqual([])
    const a2 = (await db.items.where('worldId').equals(res.worldId).toArray()).find(i => i.title === 'Арен')!
    expect([a2.coverMediaId, a2.coverCrop]).toEqual([undefined, undefined])
    expect(await db.media.where('worldId').equals(res.worldId).count()).toBe(0)
  })
  it('повреждённый файл внутри архива пропускается с предупреждением', async () => {
    await build()
    const files = unzipSync(new Uint8Array(await (await exportWorldZip('w')).arrayBuffer()))
    const path = Object.keys(files).find(p => p.startsWith('media/'))!
    files[path] = new Uint8Array([9, 9, 9])
    const res = await importWorld(new Blob([zipSync(files)]))
    expect(res.warnings).toEqual(['Файл «a.png» повреждён'])
    expect(res.problems).toEqual([])
  })
  it('посторонние и повреждённые файлы отклоняются', async () => {
    await expect(importWorld(new Blob(['просто текст']))).rejects.toThrow('Это не архив мира')
    await expect(importWorld(new Blob([zipSync({ 'a.txt': strToU8('x') })]))).rejects.toThrow('Это не архив мира')
    await expect(importWorld(new Blob([new Uint8Array([0x50, 0x4b, 1, 2, 3, 4])]))).rejects.toThrow('Архив повреждён')
    await expect(importWorld(new Blob([JSON.stringify({ format: 'world-editor/export', version: 2, world: { id: 'x' }, items: [] })]))).rejects.toThrow('более новой')
    await build()
    await expect(importWorld(await exportWorldZip('w'), { keepIds: true })).rejects.toThrow('уже существует')
    expect(await db.worlds.count()).toBe(1)
  })
})

describe('проверка целостности мира', () => {
  it('находит висящие ссылки', async () => {
    const { w, b } = await build()
    expect(await checkWorld(w.id)).toEqual([])
    await db.items.delete(b.id)
    const hero = (await db.cardTypes.toArray()).find(t => t.name === 'Герой')!
    await db.cardTypes.delete(hero.id)
    const problems = (await checkWorld(w.id)).join('\n')
    expect(problems).toContain('ведёт в никуда')
    expect(problems).toContain('тип не найден')
    expect(problems).toContain('Отношение связывает отсутствующую карточку')
    expect(await checkWorld('нет')).toEqual(['Мир не найден'])
  })
})

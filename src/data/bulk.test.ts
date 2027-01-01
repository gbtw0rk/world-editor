import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from './db'
import { itemsRepo } from './repos'
import { bulkRepo } from './bulk.repo'

const W = 'w'
beforeEach(async () => { await Promise.all(db.tables.map(t => t.clear())) })

describe('массовые действия', () => {
  it('архив нескольких элементов, восстановление и окончательное удаление только из архива', async () => {
    const a = await itemsRepo.create(W, 'card', 'А'), b = await itemsRepo.create(W, 'card', 'Б'), c = await itemsRepo.create(W, 'card', 'В')
    expect(await bulkRepo.archive([a.id, b.id])).toEqual({ done: 2, failed: [] })
    expect((await itemsRepo.listActive(W)).map(i => i.title)).toEqual(['В'])
    const early = await bulkRepo.deletePermanently([c.id, a.id])
    expect(early.done).toBe(1); expect(early.failed).toHaveLength(1); expect(early.failed[0]).toMatchObject({ id: c.id, message: 'Сначала переместите элемент в архив' })
    expect(await db.items.get(a.id)).toBeUndefined()
    expect(await bulkRepo.restore([b.id])).toEqual({ done: 1, failed: [] })
    expect((await itemsRepo.listActive(W)).map(i => i.title).sort()).toEqual(['Б', 'В'])
  })
  it('архив папки вместе с её содержимым поднимает только невыбранное', async () => {
    const f = await itemsRepo.create(W, 'folder', 'Папка')
    const a = await itemsRepo.create(W, 'card', 'А', f.id), b = await itemsRepo.create(W, 'card', 'Б', f.id)
    await bulkRepo.archive([f.id, a.id])
    expect((await db.items.get(b.id))!.parentId).toBeNull()
    expect((await db.items.get(a.id))!.archivedAt).toBeTruthy()
  })
  it('перенос нескольких элементов в папку и в корень', async () => {
    const f = await itemsRepo.create(W, 'folder', 'Папка')
    const a = await itemsRepo.create(W, 'card', 'А'), b = await itemsRepo.create(W, 'card', 'Б')
    expect(await bulkRepo.move([a.id, b.id], f.id)).toEqual({ done: 2, failed: [] })
    expect((await db.items.get(a.id))!.parentId).toBe(f.id)
    expect(await bulkRepo.move([a.id], null)).toEqual({ done: 1, failed: [] })
    expect((await db.items.get(a.id))!.parentId).toBeNull()
  })
  it('выбранный вместе с папкой потомок едет внутри неё, а не вытаскивается отдельно', async () => {
    const target = await itemsRepo.create(W, 'folder', 'Цель')
    const f = await itemsRepo.create(W, 'folder', 'Папка'), child = await itemsRepo.create(W, 'card', 'Ребёнок', f.id)
    const res = await bulkRepo.move([f.id, child.id], target.id)
    expect(res).toEqual({ done: 2, failed: [] })
    expect((await db.items.get(f.id))!.parentId).toBe(target.id)
    expect((await db.items.get(child.id))!.parentId).toBe(f.id)
  })
  it('нельзя переносить папку внутрь себя и в не-папку, ошибки собираются по элементам', async () => {
    const f = await itemsRepo.create(W, 'folder', 'Папка'), inner = await itemsRepo.create(W, 'folder', 'Внутри', f.id), card = await itemsRepo.create(W, 'card', 'К')
    const loop = await bulkRepo.move([f.id], inner.id)
    expect(loop.done).toBe(0); expect(loop.failed[0].message).toContain('внутрь самого себя')
    const toCard = await bulkRepo.move([f.id], card.id)
    expect(toCard.failed).toEqual([{ id: f.id, message: 'Папка не найдена' }])
    await itemsRepo.archive(inner.id)
    expect((await bulkRepo.move([card.id], inner.id)).failed).toHaveLength(1)
  })
})

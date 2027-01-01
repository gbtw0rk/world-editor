import { db } from './db'
import { uuid7 } from './id'
import type { Id, Tag } from './model'

const byName = (a: Tag, b: Tag) => a.name.localeCompare(b.name, 'ru')

export const tagsRepo = {
  list: async (worldId: Id): Promise<Tag[]> => (await db.tags.where('worldId').equals(worldId).toArray()).sort(byName),
  async findOrCreate(worldId: Id, name: string): Promise<Tag> {
    const clean = name.trim()
    if (!clean) throw new Error('Название тега не может быть пустым')
    const existing = (await tagsRepo.list(worldId)).find(t => t.name.toLowerCase() === clean.toLowerCase())
    if (existing) return existing
    const t = Date.now()
    const rec: Tag = { id: uuid7(), worldId, name: clean, createdAt: t, updatedAt: t }
    await db.tags.add(rec)
    return rec
  },
  async rename(id: Id, name: string) {
    const tag = await db.tags.get(id)
    if (!tag) throw new Error('Тег не найден')
    const clean = name.trim()
    if (!clean) throw new Error('Название тега не может быть пустым')
    const clash = (await tagsRepo.list(tag.worldId)).find(t => t.id !== id && t.name.toLowerCase() === clean.toLowerCase())
    if (clash) throw new Error('Тег с таким названием уже есть')
    await db.tags.update(id, { name: clean, updatedAt: Date.now() })
  },
  async remove(id: Id) {
    await db.transaction('rw', db.tags, db.itemTags, async () => {
      await db.itemTags.where('tagId').equals(id).delete()
      await db.tags.delete(id)
    })
  },
  async forItems(itemIds: Id[]): Promise<Map<Id, Id[]>> {
    const rows = await db.itemTags.where('itemId').anyOf(itemIds).toArray()
    const out = new Map<Id, Id[]>()
    for (const r of rows) out.set(r.itemId, [...(out.get(r.itemId) ?? []), r.tagId])
    return out
  },
  async setForItem(itemId: Id, tagIds: Id[]) {
    const found = (await db.tags.bulkGet([...new Set(tagIds)])).filter((t): t is Tag => !!t)
    await db.transaction('rw', db.itemTags, async () => {
      await db.itemTags.where('itemId').equals(itemId).delete()
      await db.itemTags.bulkAdd(found.map(t => ({ itemId, tagId: t.id })))
    })
  },
}

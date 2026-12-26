import { db } from './db'
import { uuid7 } from './id'
import { gregorian } from './calendar'
import { seedStandardTypes } from './seed'
import type { Id, Item, ItemKind, WorldRec } from './model'
import type { WorldInfo } from '../types'

const now = () => Date.now()

export const worldsRepo = {
  list: () => db.worlds.orderBy('updatedAt').reverse().toArray(),
  async create(info: WorldInfo): Promise<WorldRec> {
    const cal = gregorian(info.id), t = now()
    const rec: WorldRec = { ...info, mainCalendarId: cal.id, createdAt: t, updatedAt: t }
    await db.transaction('rw', db.worlds, db.calendars, async () => { await db.calendars.add(cal); await db.worlds.add(rec) })
    await seedStandardTypes(rec.id)
    return (await db.worlds.get(rec.id)) ?? rec
  },
  async rename(id: Id, name: string) {
    const title = name.trim()
    if (!title) throw new Error('Название мира не может быть пустым')
    if (!(await db.worlds.get(id))) throw new Error('Мир не найден')
    await db.worlds.update(id, { name: title, updatedAt: now() })
  },
}

async function isDescendant(id: Id, ofId: Id): Promise<boolean> {
  let cur: Id | null = id
  while (cur) { if (cur === ofId) return true; cur = (await db.items.get(cur))?.parentId ?? null }
  return false
}

export const itemsRepo = {
  async listActive(worldId: Id): Promise<Item[]> {
    return db.items.where('worldId').equals(worldId).filter(i => !i.archivedAt).sortBy('sortKey')
  },
  listArchive: (worldId: Id): Promise<Item[]> => db.items.where('worldId').equals(worldId).filter(i => !!i.archivedAt).toArray(),
  async create(worldId: Id, kind: ItemKind, title: string, parentId: Id | null = null, extra: Partial<Item> = {}): Promise<Item> {
    const t = now()
    const item: Item = { id: uuid7(), worldId, kind, title, parentId, props: {}, aliases: [], sortKey: t, createdAt: t, updatedAt: t, ...extra }
    await db.items.add(item)
    return item
  },
  update: (id: Id, patch: Partial<Item>) => db.items.update(id, { ...patch, updatedAt: now() }),
  async move(id: Id, parentId: Id | null) {
    if (parentId && (await isDescendant(parentId, id))) throw new Error('Нельзя переместить элемент внутрь самого себя')
    await itemsRepo.update(id, { parentId })
  },
  async archive(id: Id) {
    await db.transaction('rw', db.items, async () => {
      const it = await db.items.get(id)
      if (!it) return
      await db.items.where('[worldId+parentId]').equals([it.worldId, id]).modify({ parentId: it.parentId })
      await db.items.update(id, { archivedAt: now(), updatedAt: now() })
    })
  },
  async restore(id: Id) {
    const it = await db.items.get(id)
    if (!it) return
    const parent = it.parentId ? await db.items.get(it.parentId) : undefined
    await db.items.update(id, { archivedAt: undefined, parentId: parent && !parent.archivedAt ? it.parentId : null, updatedAt: now() })
  },
  async deletePermanently(id: Id) {
    const it = await db.items.get(id)
    if (!it) return
    if (!it.archivedAt) throw new Error('Сначала переместите элемент в архив')
    await db.transaction('rw', [db.items, db.itemData, db.revisions, db.itemTags, db.mentions, db.relations], async () => {
      await db.itemData.delete(id)
      await db.revisions.where('itemId').equals(id).delete()
      await db.itemTags.where('itemId').equals(id).delete()
      await db.mentions.where('fromId').equals(id).delete(); await db.mentions.where('toId').equals(id).delete()
      await db.relations.where('fromId').equals(id).delete(); await db.relations.where('toId').equals(id).delete()
      await db.items.delete(id)
    })
  },
}

export async function exportWorld(worldId: Id) {
  const by = (t: { where: (k: string) => { equals: (v: string) => { toArray: () => Promise<unknown[]> } } }) => t.where('worldId').equals(worldId).toArray()
  const items = (await db.items.where('worldId').equals(worldId).toArray())
  const ids = items.map(i => i.id)
  const typeIds = (await db.cardTypes.where('worldId').equals(worldId).toArray()).map(t => t.id)
  const media = (await db.media.where('worldId').equals(worldId).toArray()).map(({ blob: _blob, ...m }) => m)
  return {
    format: 'world-editor/export', version: 1, exportedAt: now(),
    world: await db.worlds.get(worldId), items, media,
    calendars: await by(db.calendars), cardTypes: await by(db.cardTypes), propertyDefs: await by(db.propertyDefs),
    relationTypes: await by(db.relationTypes), relations: await by(db.relations), tags: await by(db.tags),
    itemData: await db.itemData.where('itemId').anyOf(ids).toArray(),
    templates: await db.templates.where('typeId').anyOf(typeIds).toArray(),
    typeProps: await db.typeProps.where('typeId').anyOf(typeIds).toArray(),
    itemTags: await db.itemTags.where('itemId').anyOf(ids).toArray(),
    revisions: await db.revisions.where('itemId').anyOf(ids).toArray(),
  }
}

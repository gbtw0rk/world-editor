import { db } from './db'
import { uuid7 } from './id'
import type { CardType, Id } from './model'

const now = () => Date.now()
const byCreated = (a: CardType, b: CardType) => a.createdAt - b.createdAt

async function isDescendantType(id: Id, ofId: Id): Promise<boolean> {
  let cur: Id | null = id
  const seen = new Set<Id>()
  while (cur && !seen.has(cur)) { if (cur === ofId) return true; seen.add(cur); cur = (await db.cardTypes.get(cur))?.parentId ?? null }
  return false
}

/** Глубина дерева типов в данных не ограничена; два уровня (категория → подтип) держит только интерфейс. */
export const typesRepo = {
  listActive: async (worldId: Id): Promise<CardType[]> => (await db.cardTypes.where('worldId').equals(worldId).filter(t => !t.archivedAt).toArray()).sort(byCreated),
  listArchive: async (worldId: Id): Promise<CardType[]> => (await db.cardTypes.where('worldId').equals(worldId).filter(t => !!t.archivedAt).toArray()).sort(byCreated),
  async create(worldId: Id, name: string, parentId: Id | null = null, extra: Partial<CardType> = {}): Promise<CardType> {
    const t = now()
    const rec: CardType = { id: uuid7(), worldId, parentId, name, createdAt: t, updatedAt: t, ...extra }
    await db.cardTypes.add(rec)
    return rec
  },
  update: (id: Id, patch: Partial<Pick<CardType, 'name' | 'icon' | 'color'>>) => db.cardTypes.update(id, { ...patch, updatedAt: now() }),
  async move(id: Id, parentId: Id | null) {
    if (parentId && (await isDescendantType(parentId, id))) throw new Error('Нельзя переместить тип внутрь самого себя')
    await db.cardTypes.update(id, { parentId, updatedAt: now() })
  },
  /** Что затронет удаление: для диалога переноса. */
  async impact(id: Id) {
    const t = await db.cardTypes.get(id)
    return {
      cards: await db.items.where('typeId').equals(id).count(),
      subtypes: await db.cardTypes.where('parentId').equals(id).filter(c => !c.archivedAt).count(),
      localProps: t ? await db.propertyDefs.where('worldId').equals(t.worldId).filter(d => d.ownerTypeId === id && !d.archivedAt).count() : 0,
    }
  },
  /**
   * В архив. Карточки типа переносятся в `moveCardsTo` или остаются без типа (сами карточки не удаляются).
   * Подтипы поднимаются на уровень выше, как содержимое папки.
   */
  async archive(id: Id, opts: { moveCardsTo?: Id | null } = {}) {
    await db.transaction('rw', db.cardTypes, db.items, async () => {
      const t = await db.cardTypes.get(id)
      if (!t) return
      const target = opts.moveCardsTo ?? null
      if (target) {
        const dest = await db.cardTypes.get(target)
        if (!dest || dest.archivedAt || target === id) throw new Error('Некорректный тип для переноса карточек')
      }
      await db.cardTypes.where('parentId').equals(id).modify({ parentId: t.parentId })
      await db.items.where('typeId').equals(id).modify(it => { if (target) it.typeId = target; else delete it.typeId; it.updatedAt = now() })
      await db.cardTypes.update(id, { archivedAt: now(), updatedAt: now() })
    })
  },
  async restore(id: Id) {
    const t = await db.cardTypes.get(id)
    if (!t) return
    const parent = t.parentId ? await db.cardTypes.get(t.parentId) : undefined
    await db.cardTypes.update(id, { archivedAt: undefined, parentId: parent && !parent.archivedAt ? t.parentId : null, updatedAt: now() })
  },
  /** Окончательно: только из архива. Локальные свойства типа удаляются вместе со значениями в карточках. */
  async deletePermanently(id: Id) {
    const t = await db.cardTypes.get(id)
    if (!t) return
    if (!t.archivedAt) throw new Error('Сначала переместите тип в архив')
    await db.transaction('rw', [db.cardTypes, db.typeProps, db.templates, db.propertyDefs, db.items, db.relationTypes], async () => {
      const local = await db.propertyDefs.where('worldId').equals(t.worldId).filter(d => d.ownerTypeId === id).toArray()
      const localIds = new Set(local.map(d => d.id))
      if (localIds.size) {
        await db.typeProps.filter(tp => localIds.has(tp.propertyId)).delete()
        await db.items.where('worldId').equals(t.worldId).modify(it => { for (const k of localIds) delete it.props[k] })
        await db.propertyDefs.bulkDelete([...localIds])
      }
      await db.typeProps.where('typeId').equals(id).delete()
      await db.templates.where('typeId').equals(id).delete()
      await db.items.where('typeId').equals(id).modify(it => { delete it.typeId })
      await db.cardTypes.where('parentId').equals(id).modify({ parentId: t.parentId })
      await db.relationTypes.where('worldId').equals(t.worldId).modify(r => {
        if (r.allowedFrom) r.allowedFrom = r.allowedFrom.filter(x => x !== id)
        if (r.allowedTo) r.allowedTo = r.allowedTo.filter(x => x !== id)
      })
      await db.cardTypes.delete(id)
    })
  },
}

import { db } from './db'
import { uuid7 } from './id'
import type { Id, PropertyDef, PropType, TypeProp } from './model'

const now = () => Date.now()
const byCreated = (a: PropertyDef, b: PropertyDef) => a.createdAt - b.createdAt

export interface NewProperty { name: string; type: PropType; config?: Record<string, unknown>; scope: 'global' | 'type'; ownerTypeId?: Id }

export const propsRepo = {
  listActive: async (worldId: Id): Promise<PropertyDef[]> => (await db.propertyDefs.where('worldId').equals(worldId).filter(d => !d.archivedAt).toArray()).sort(byCreated),
  listArchive: async (worldId: Id): Promise<PropertyDef[]> => (await db.propertyDefs.where('worldId').equals(worldId).filter(d => !!d.archivedAt).toArray()).sort(byCreated),
  /** Локальное свойство сразу привязывается к своему типу; глобальное привязывают через attach. */
  async create(worldId: Id, input: NewProperty): Promise<PropertyDef> {
    if (input.scope === 'type' && !input.ownerTypeId) throw new Error('У локального свойства должен быть тип-владелец')
    const t = now()
    const def: PropertyDef = { id: uuid7(), worldId, name: input.name, type: input.type, config: input.config ?? {}, scope: input.scope, ownerTypeId: input.ownerTypeId, createdAt: t, updatedAt: t }
    await db.transaction('rw', db.propertyDefs, db.typeProps, async () => {
      await db.propertyDefs.add(def)
      if (input.scope === 'type') await propsRepo.attach(input.ownerTypeId!, def.id)
    })
    return def
  },
  async attach(typeId: Id, propertyId: Id, order?: number) {
    if (await db.typeProps.get([typeId, propertyId])) return
    const siblings = await db.typeProps.where('typeId').equals(typeId).toArray()
    await db.typeProps.add({ typeId, propertyId, order: order ?? siblings.reduce((m, s) => Math.max(m, s.order), -1) + 1 })
  },
  /** Отвязка только убирает свойство из набора типа; значения в карточках не удаляются (остаются скрытыми). */
  detach: (typeId: Id, propertyId: Id) => db.typeProps.delete([typeId, propertyId]),
  async setOverrides(typeId: Id, propertyId: Id, overrides: Record<string, unknown>) {
    if ('type' in overrides) throw new Error('Переопределение не может менять тип значения')
    await db.typeProps.update([typeId, propertyId], { overrides })
  },
  async reorder(typeId: Id, orderedPropertyIds: Id[]) {
    await db.transaction('rw', db.typeProps, async () => {
      for (const [i, pid] of orderedPropertyIds.entries()) await db.typeProps.update([typeId, pid], { order: i })
    })
  },
  /** Где используется свойство: для предупреждения перед удалением. */
  async usage(id: Id) {
    const def = await db.propertyDefs.get(id)
    if (!def) return { types: [] as Id[], cards: 0 }
    const types = (await db.typeProps.filter(tp => tp.propertyId === id).toArray()).map((tp: TypeProp) => tp.typeId)
    const cards = await db.items.where('worldId').equals(def.worldId).filter(i => id in i.props).count()
    return { types, cards }
  },
  async update(id: Id, patch: Partial<Pick<PropertyDef, 'name' | 'config' | 'type'>>) {
    const def = await db.propertyDefs.get(id)
    if (!def) return
    if (patch.type && patch.type !== def.type && (await propsRepo.usage(id)).cards > 0)
      throw new Error('Тип значения нельзя менять, пока свойство заполнено в карточках')
    await db.propertyDefs.update(id, { ...patch, updatedAt: now() })
  },
  /** В архив: определение и привязки сохраняются, значения остаются в карточках (скрыты, пока свойство в архиве). */
  archive: (id: Id) => db.propertyDefs.update(id, { archivedAt: now(), updatedAt: now() }),
  restore: (id: Id) => db.propertyDefs.update(id, { archivedAt: undefined, updatedAt: now() }),
  /** Окончательно: только из архива; убирает привязки и значения во всех карточках. */
  async deletePermanently(id: Id) {
    const def = await db.propertyDefs.get(id)
    if (!def) return
    if (!def.archivedAt) throw new Error('Сначала переместите свойство в архив')
    await db.transaction('rw', db.propertyDefs, db.typeProps, db.items, async () => {
      await db.typeProps.filter(tp => tp.propertyId === id).delete()
      await db.items.where('worldId').equals(def.worldId).filter(i => id in i.props).modify(it => { delete it.props[id] })
      await db.propertyDefs.delete(id)
    })
  },
}

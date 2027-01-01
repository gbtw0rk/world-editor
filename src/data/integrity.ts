import { db } from './db'
import type { Id } from './model'

export async function checkWorld(worldId: Id): Promise<string[]> {
  const problems: string[] = []
  const world = await db.worlds.get(worldId)
  if (!world) return ['Мир не найден']
  const [items, types, defs, templates, relTypes, relations, tags, calendars, media] = await Promise.all([
    db.items.where('worldId').equals(worldId).toArray(),
    db.cardTypes.where('worldId').equals(worldId).toArray(),
    db.propertyDefs.where('worldId').equals(worldId).toArray(),
    db.templates.filter(t => t.worldId === worldId).toArray(),
    db.relationTypes.where('worldId').equals(worldId).toArray(),
    db.relations.where('worldId').equals(worldId).toArray(),
    db.tags.where('worldId').equals(worldId).toArray(),
    db.calendars.where('worldId').equals(worldId).toArray(),
    db.media.where('worldId').equals(worldId).toArray(),
  ])
  const itemIds = new Set(items.map(i => i.id)), typeIds = new Set(types.map(t => t.id)), defById = new Map(defs.map(d => [d.id, d]))
  const mediaIds = new Set(media.map(m => m.id)), tagIds = new Set(tags.map(t => t.id)), relTypeIds = new Set(relTypes.map(t => t.id))
  if (!calendars.some(c => c.id === world.mainCalendarId)) problems.push('Не найден основной календарь мира')
  if (world.coverMediaId && !mediaIds.has(world.coverMediaId)) problems.push('Обложка мира ссылается на отсутствующий файл')
  for (const i of items) {
    if (i.parentId && !itemIds.has(i.parentId)) problems.push(`«${i.title}»: папка не найдена`)
    if (i.typeId && !typeIds.has(i.typeId)) problems.push(`«${i.title}»: тип не найден`)
    if (i.coverMediaId && !mediaIds.has(i.coverMediaId)) problems.push(`«${i.title}»: файл обложки не найден`)
    for (const [pid, value] of Object.entries(i.props ?? {})) {
      const def = defById.get(pid)
      if (!def) { problems.push(`«${i.title}»: значение неизвестного свойства`); continue }
      const refs = def.type === 'link' ? [value] : def.type === 'links' && Array.isArray(value) ? value : []
      for (const r of refs) if (typeof r === 'string' && !itemIds.has(r)) problems.push(`«${i.title}»: ссылка в свойстве «${def.name}» ведёт в никуда`)
    }
  }
  for (const t of types) if (t.parentId && !typeIds.has(t.parentId)) problems.push(`Тип «${t.name}»: родитель не найден`)
  for (const d of defs) if (d.ownerTypeId && !typeIds.has(d.ownerTypeId)) problems.push(`Свойство «${d.name}»: тип-владелец не найден`)
  for (const t of templates) if (!typeIds.has(t.typeId)) problems.push(`Шаблон «${t.name}»: тип не найден`)
  const typeProps = await db.typeProps.where('typeId').anyOf([...typeIds]).toArray()
  for (const tp of typeProps) if (!defById.has(tp.propertyId)) problems.push('Привязка свойства к типу ведёт на отсутствующее свойство')
  for (const r of relations) {
    if (!relTypeIds.has(r.typeId)) problems.push('Отношение: тип отношения не найден')
    if (!itemIds.has(r.fromId) || !itemIds.has(r.toId)) problems.push('Отношение связывает отсутствующую карточку')
  }
  const data = await db.itemData.where('itemId').anyOf([...itemIds]).toArray()
  const withData = new Set(data.map(d => d.itemId))
  for (const id of withData) if (!itemIds.has(id)) problems.push('Данные инструмента без элемента')
  const itemTags = await db.itemTags.where('itemId').anyOf([...itemIds]).toArray()
  for (const it of itemTags) if (!tagIds.has(it.tagId)) problems.push('Элемент помечен отсутствующим тегом')
  return problems
}

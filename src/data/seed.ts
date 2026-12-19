import { db } from './db'
import { typesRepo } from './types.repo'
import { propsRepo } from './props.repo'
import type { Id } from './model'

/** Начальные типы. Названия категорий и подтипов подтверждены архивом VVD (15.4); это обычные данные, любой тип можно изменить или удалить. */
export const STANDARD_TYPES: { name: string; sub?: string[] }[] = [
  { name: 'Персонаж', sub: ['Герой', 'Злодей', 'Маг'] },
  { name: 'Экология', sub: ['Флора', 'Фауна'] },
  { name: 'Событие' },
  { name: 'Фракция' },
  { name: 'Предмет' },
  { name: 'Местоположение' },
  { name: 'Лор', sub: ['Легенда', 'Система магии', 'Религия', 'История'] },
  { name: 'Вид' },
]

/**
 * Добавляет в мир начальные типы один раз (флаг typesSeededAt), так что удалённые пользователем типы не возвращаются.
 * Вызывается при создании мира и при открытии старого мира. Возвращает true, если что-то добавлено.
 * Предположение (не подтверждено архивом): у типа «Событие» есть глобальное свойство «Дата» (точка или период),
 * нужное для хронологии (решение: событие это карточка, дата её свойство).
 */
export async function seedStandardTypes(worldId: Id): Promise<boolean> {
  return db.transaction('rw', [db.worlds, db.cardTypes, db.propertyDefs, db.typeProps], async () => {
    const w = await db.worlds.get(worldId)
    if (!w || w.typesSeededAt) return false
    const base = Date.now()
    let n = 0
    let eventId: Id | undefined
    for (const t of STANDARD_TYPES) {
      const cat = await typesRepo.create(worldId, t.name, null, { createdAt: base + n++ })
      if (t.name === 'Событие') eventId = cat.id
      for (const s of t.sub ?? []) await typesRepo.create(worldId, s, cat.id, { createdAt: base + n++ })
    }
    const date = await propsRepo.create(worldId, { name: 'Дата', type: 'date', config: { range: true }, scope: 'global' })
    if (eventId) await propsRepo.attach(eventId, date.id)
    await db.worlds.update(worldId, { typesSeededAt: Date.now() })
    return true
  })
}

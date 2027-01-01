import type { CardType, Id, Item, ItemKind } from './data/model'

export type SortMode = 'manual' | 'name' | 'created' | 'updated'
export interface DocFilter { query: string; kinds: ItemKind[]; typeId: Id | null }
export interface Row { item: Item; depth: number }
export interface MoveTarget { id: Id; title: string; depth: number }

export const EMPTY_FILTER: DocFilter = { query: '', kinds: [], typeId: null }
export const SORT_LABEL: Record<SortMode, string> = { manual: 'Вручную', name: 'По названию', created: 'Сначала новые', updated: 'Сначала изменённые' }
export const SORT_ORDER: SortMode[] = ['manual', 'name', 'created', 'updated']
export const KIND_LABEL: Record<ItemKind, string> = { folder: 'Папки', card: 'Карточки', document: 'Документы', map: 'Карты', canvas: 'Холсты', timeline: 'Хронологии', tree: 'Деревья отношений' }
export const KIND_ORDER: ItemKind[] = ['folder', 'card', 'document', 'map', 'canvas', 'timeline', 'tree']

const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })

export const isFiltering = (f: DocFilter) => f.query.trim() !== '' || f.kinds.length > 0 || f.typeId !== null
export const activeFilterCount = (f: DocFilter) => (f.kinds.length > 0 ? 1 : 0) + (f.typeId ? 1 : 0)

export function typeWithDescendants(typeId: Id, types: CardType[]): Set<Id> {
  const out = new Set<Id>([typeId])
  let grew = true
  while (grew) {
    grew = false
    for (const t of types) if (t.parentId && out.has(t.parentId) && !out.has(t.id)) { out.add(t.id); grew = true }
  }
  return out
}

export function sortItems(items: Item[], mode: SortMode, foldersFirst: boolean): Item[] {
  const cmp = (a: Item, b: Item): number =>
    mode === 'name' ? collator.compare(a.title, b.title)
      : mode === 'created' ? b.createdAt - a.createdAt
        : mode === 'updated' ? b.updatedAt - a.updatedAt
          : a.sortKey - b.sortKey
  return [...items].sort((a, b) => {
    if (foldersFirst && (a.kind === 'folder') !== (b.kind === 'folder')) return a.kind === 'folder' ? -1 : 1
    return cmp(a, b) || a.id.localeCompare(b.id)
  })
}

export function matches(d: Item, f: DocFilter, typeIds: Set<Id> | null): boolean {
  const q = f.query.trim().toLowerCase()
  if (q && !d.title.toLowerCase().includes(q) && !d.aliases.some(a => a.toLowerCase().includes(q))) return false
  if (f.kinds.length > 0 && !f.kinds.includes(d.kind)) return false
  if (typeIds && !(d.kind === 'card' && d.typeId && typeIds.has(d.typeId))) return false
  return true
}

export function buildRows(items: Item[], open: Record<Id, boolean>, f: DocFilter, mode: SortMode, foldersFirst: boolean, types: CardType[]): Row[] {
  if (isFiltering(f)) {
    const typeIds = f.typeId ? typeWithDescendants(f.typeId, types) : null
    return sortItems(items.filter(d => matches(d, f, typeIds)), mode, foldersFirst).map(item => ({ item, depth: 0 }))
  }
  const ids = new Set(items.map(i => i.id))
  const byParent = new Map<Id | null, Item[]>()
  for (const d of items) {
    const key = d.parentId && ids.has(d.parentId) ? d.parentId : null
    const list = byParent.get(key)
    if (list) list.push(d); else byParent.set(key, [d])
  }
  const rows: Row[] = []
  const walk = (parent: Id | null, depth: number) => {
    for (const d of sortItems(byParent.get(parent) ?? [], mode, foldersFirst)) {
      rows.push({ item: d, depth })
      if (d.kind === 'folder' && open[d.id]) walk(d.id, depth + 1)
    }
  }
  walk(null, 0)
  return rows
}

export function rangeBetween(order: Id[], a: Id, b: Id): Id[] {
  const i = order.indexOf(a), j = order.indexOf(b)
  if (i < 0 || j < 0) return [b]
  return order.slice(Math.min(i, j), Math.max(i, j) + 1)
}

export function descendantIds(items: Item[], id: Id): Set<Id> {
  const out = new Set<Id>()
  const queue = [id]
  while (queue.length) {
    const cur = queue.pop()!
    for (const d of items) if (d.parentId === cur && !out.has(d.id)) { out.add(d.id); queue.push(d.id) }
  }
  return out
}

export function moveTargets(items: Item[], selected: Set<Id>): MoveTarget[] {
  const blocked = new Set<Id>()
  for (const id of selected) { blocked.add(id); for (const x of descendantIds(items, id)) blocked.add(x) }
  const folders = items.filter(i => i.kind === 'folder' && !blocked.has(i.id))
  const ids = new Set(folders.map(f => f.id))
  const byParent = new Map<Id | null, Item[]>()
  for (const f of folders) {
    const key = f.parentId && ids.has(f.parentId) ? f.parentId : null
    const list = byParent.get(key)
    if (list) list.push(f); else byParent.set(key, [f])
  }
  const out: MoveTarget[] = []
  const walk = (parent: Id | null, depth: number) => {
    for (const f of sortItems(byParent.get(parent) ?? [], 'name', false)) { out.push({ id: f.id, title: f.title, depth }); walk(f.id, depth + 1) }
  }
  walk(null, 0)
  return out
}

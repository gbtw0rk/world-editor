import { db } from './db'
import { itemsRepo } from './repos'
import type { Id } from './model'

export interface BulkResult { done: number; failed: { id: Id; message: string }[] }

async function each(ids: Id[], fn: (id: Id) => Promise<unknown>): Promise<BulkResult> {
  const failed: BulkResult['failed'] = []
  let done = 0
  for (const id of ids) {
    try { await fn(id); done++ } catch (e) { failed.push({ id, message: (e as Error).message }) }
  }
  return { done, failed }
}

async function hasSelectedAncestor(id: Id, selected: Set<Id>): Promise<boolean> {
  let cur = (await db.items.get(id))?.parentId ?? null
  const seen = new Set<Id>()
  while (cur && !seen.has(cur)) {
    if (selected.has(cur)) return true
    seen.add(cur)
    cur = (await db.items.get(cur))?.parentId ?? null
  }
  return false
}

export const bulkRepo = {
  archive: (ids: Id[]) => each(ids, id => itemsRepo.archive(id)),
  restore: (ids: Id[]) => each(ids, id => itemsRepo.restore(id)),
  deletePermanently: (ids: Id[]) => each(ids, id => itemsRepo.deletePermanently(id)),
  async move(ids: Id[], parentId: Id | null): Promise<BulkResult> {
    if (parentId) {
      const target = await db.items.get(parentId)
      if (!target || target.kind !== 'folder' || target.archivedAt) return { done: 0, failed: ids.map(id => ({ id, message: 'Папка не найдена' })) }
    }
    const selected = new Set(ids)
    const roots: Id[] = []
    for (const id of ids) if (!(await hasSelectedAncestor(id, selected))) roots.push(id)
    const result = await each(roots, id => itemsRepo.move(id, parentId))
    return { done: result.done + (ids.length - roots.length), failed: result.failed }
  },
}

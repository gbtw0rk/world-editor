import { db } from './db'
import { uuid7 } from './id'
import type { Id, Media } from './model'

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('')
const kindOf = (mime: string): Media['kind'] => mime.startsWith('image/') ? 'image' : mime.startsWith('audio/') ? 'audio' : mime.startsWith('video/') ? 'video' : 'file'
const byCreated = (a: Media, b: Media) => b.createdAt - a.createdAt

export const mediaRepo = {
  async add(worldId: Id, file: Blob & { name?: string }): Promise<Media> {
    const hash = hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
    const existing = await db.media.where('hash').equals(hash).filter(m => m.worldId === worldId).first()
    if (existing) {
      if (!existing.archivedAt) return existing
      await db.media.update(existing.id, { archivedAt: undefined, updatedAt: Date.now() })
      return (await db.media.get(existing.id)) ?? existing
    }
    const t = Date.now()
    const mime = file.type || 'application/octet-stream'
    const rec: Media = { id: uuid7(), worldId, kind: kindOf(mime), mime, size: file.size, hash, blob: file, name: file.name ?? 'file', createdAt: t, updatedAt: t }
    await db.media.add(rec)
    return rec
  },
  get: (id: Id) => db.media.get(id),
  listActive: async (worldId: Id): Promise<Media[]> => (await db.media.where('worldId').equals(worldId).filter(m => !m.archivedAt).toArray()).sort(byCreated),
  listArchive: async (worldId: Id): Promise<Media[]> => (await db.media.where('worldId').equals(worldId).filter(m => !!m.archivedAt).toArray()).sort(byCreated),
  async usage(id: Id): Promise<number> {
    const m = await db.media.get(id)
    if (!m) return 0
    const cards = await db.items.where('worldId').equals(m.worldId).filter(i => i.coverMediaId === id).count()
    const world = await db.worlds.get(m.worldId)
    return cards + (world?.coverMediaId === id ? 1 : 0)
  },
  async archive(id: Id) {
    const m = await db.media.get(id)
    if (!m) throw new Error('Файл не найден')
    if (m.archivedAt) return
    const used = await mediaRepo.usage(id)
    if (used > 0) throw new Error(`Файл используется (${used}). Сначала уберите его из карточек и мира`)
    await db.media.update(id, { archivedAt: Date.now(), updatedAt: Date.now() })
  },
  async restore(id: Id) {
    await db.media.update(id, { archivedAt: undefined, updatedAt: Date.now() })
  },
  async deletePermanently(id: Id) {
    const m = await db.media.get(id)
    if (!m) return
    if (!m.archivedAt) throw new Error('Сначала переместите файл в архив')
    await db.media.delete(id)
  },
}

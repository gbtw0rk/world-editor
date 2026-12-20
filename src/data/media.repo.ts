import { db } from './db'
import { uuid7 } from './id'
import type { Id, Media } from './model'

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('')
const kindOf = (mime: string): Media['kind'] => mime.startsWith('image/') ? 'image' : mime.startsWith('audio/') ? 'audio' : mime.startsWith('video/') ? 'video' : 'file'

export const mediaRepo = {
  async add(worldId: Id, file: Blob & { name?: string }): Promise<Media> {
    const hash = hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
    const existing = await db.media.where('hash').equals(hash).filter(m => m.worldId === worldId).first()
    if (existing) return existing
    const t = Date.now()
    const mime = file.type || 'application/octet-stream'
    const rec: Media = { id: uuid7(), worldId, kind: kindOf(mime), mime, size: file.size, hash, blob: file, name: file.name ?? 'file', createdAt: t, updatedAt: t }
    await db.media.add(rec)
    return rec
  },
  get: (id: Id) => db.media.get(id),
}

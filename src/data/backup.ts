import { zip, unzip, strToU8, strFromU8 } from 'fflate'
import type { Zippable } from 'fflate'
import { db } from './db'
import { uuid7 } from './id'
import { exportWorld } from './repos'
import { checkWorld } from './integrity'
import type { Id, Media, WorldRec } from './model'

export type WorldExport = Awaited<ReturnType<typeof exportWorld>>
export interface ImportResult { worldId: Id; name: string; counts: Record<string, number>; warnings: string[]; problems: string[] }
interface Manifest { format: 'world-editor/backup'; version: 1; exportedAt: number; worldName: string; media: Record<Id, string> }

const MEDIA_DIR = 'media/'
const safe = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60) || 'file'
const zipAsync = (files: Zippable) => new Promise<Uint8Array>((res, rej) => zip(files, (e, d) => e ? rej(e) : res(d)))
const unzipAsync = (data: Uint8Array) => new Promise<Record<string, Uint8Array>>((res, rej) => unzip(data, (e, d) => e ? rej(e) : res(d)))

export async function exportWorldZip(worldId: Id): Promise<Blob> {
  const data = await exportWorld(worldId)
  const media = await db.media.where('worldId').equals(worldId).toArray()
  const files: Zippable = {}
  const paths: Record<Id, string> = {}
  for (const m of media) {
    const path = `${MEDIA_DIR}${m.id}__${safe(m.name)}`
    paths[m.id] = path
    files[path] = [new Uint8Array(await m.blob.arrayBuffer()), { level: 0 }]
  }
  const manifest: Manifest = { format: 'world-editor/backup', version: 1, exportedAt: Date.now(), worldName: data.world?.name ?? '', media: paths }
  files['manifest.json'] = [strToU8(JSON.stringify(manifest, null, 2)), { level: 6 }]
  files['data.json'] = [strToU8(JSON.stringify(data)), { level: 6 }]
  const bytes = await zipAsync(files)
  return new Blob([bytes], { type: 'application/zip' })
}

const sha256 = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('')

function remap(value: unknown, ids: Map<string, string>, oldWorld: string, newWorld: string, key?: string): unknown {
  if (typeof value === 'string') {
    if (key === 'worldId') return value === oldWorld ? newWorld : value
    return ids.get(value) ?? value
  }
  if (value instanceof Blob) return value
  if (Array.isArray(value)) return value.map(v => remap(v, ids, oldWorld, newWorld, key))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[ids.get(k) ?? k] = remap(v, ids, oldWorld, newWorld, k)
    return out
  }
  return value
}

async function readArchive(file: Blob): Promise<{ data: unknown; files: Record<string, Uint8Array>; manifest?: Manifest }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let files: Record<string, Uint8Array>
    try { files = await unzipAsync(bytes) } catch { throw new Error('Архив повреждён') }
    if (!files['data.json']) throw new Error('Это не архив мира')
    const manifest = files['manifest.json'] ? JSON.parse(strFromU8(files['manifest.json'])) as Manifest : undefined
    return { data: JSON.parse(strFromU8(files['data.json'])), files, manifest }
  }
  try { return { data: JSON.parse(strFromU8(bytes)), files: {} } } catch { throw new Error('Это не архив мира') }
}

export async function importWorld(file: Blob, opts: { keepIds?: boolean } = {}): Promise<ImportResult> {
  const { data: raw, files, manifest } = await readArchive(file)
  const data = raw as Partial<WorldExport>
  if (!data || data.format !== 'world-editor/export' || !data.world || !Array.isArray(data.items)) throw new Error('Это не архив мира')
  if ((data.version ?? 0) > 1) throw new Error('Архив создан более новой версией приложения')
  const world = data.world as WorldRec
  const warnings: string[] = []
  const exists = !!(await db.worlds.get(world.id))
  if (opts.keepIds && exists) throw new Error('Мир с таким идентификатором уже существует')
  const newWorld = opts.keepIds ? world.id : uuid7()

  const list = <T,>(v: T[] | undefined): T[] => Array.isArray(v) ? v : []
  const mediaMeta = list(data.media as Omit<Media, 'blob'>[] | undefined)
  const goodMedia: Media[] = [], missing = new Set<Id>()
  for (const m of mediaMeta) {
    const path = manifest?.media?.[m.id] ?? Object.keys(files).find(p => p.startsWith(`${MEDIA_DIR}${m.id}`))
    const bytes = path ? files[path] : undefined
    if (!bytes) { missing.add(m.id); warnings.push(`Нет файла «${m.name}»`); continue }
    if (m.hash && (await sha256(bytes)) !== m.hash) { missing.add(m.id); warnings.push(`Файл «${m.name}» повреждён`); continue }
    goodMedia.push({ ...m, blob: new Blob([bytes], { type: m.mime }) })
  }

  const items = list(data.items).map(i => missing.has(i.coverMediaId ?? '') ? { ...i, coverMediaId: undefined, coverCrop: undefined, coverPortrait: undefined } : i)
  const worldRec: WorldRec = missing.has(world.coverMediaId ?? '') ? { ...world, coverMediaId: undefined } : world
  const tables = {
    items, itemData: list(data.itemData), cardTypes: list(data.cardTypes), propertyDefs: list(data.propertyDefs), typeProps: list(data.typeProps),
    templates: list(data.templates), relationTypes: list(data.relationTypes), relations: list(data.relations), tags: list(data.tags),
    itemTags: list(data.itemTags), revisions: list(data.revisions), calendars: list(data.calendars), media: goodMedia as unknown[],
  }

  const ids = new Map<string, string>()
  const register = (rows: { id?: string }[]) => { for (const r of rows) if (r.id) ids.set(r.id, opts.keepIds ? r.id : uuid7()) }
  for (const key of ['items', 'cardTypes', 'propertyDefs', 'templates', 'relationTypes', 'relations', 'tags', 'revisions', 'calendars', 'media'] as const) register(tables[key] as { id?: string }[])
  const mapped = remap({ world: worldRec, ...tables }, ids, world.id, newWorld) as { world: WorldRec } & typeof tables

  const duplicate = !opts.keepIds && exists
  const finalWorld: WorldRec = { ...mapped.world, id: newWorld, name: duplicate ? `${world.name} (копия)` : world.name, updatedAt: Date.now() }
  await db.transaction('rw', db.tables, async () => {
    await db.worlds.add(finalWorld)
    await db.calendars.bulkAdd(mapped.calendars as never[])
    await db.items.bulkAdd(mapped.items as never[])
    await db.itemData.bulkAdd(mapped.itemData as never[])
    await db.cardTypes.bulkAdd(mapped.cardTypes as never[])
    await db.propertyDefs.bulkAdd(mapped.propertyDefs as never[])
    await db.typeProps.bulkAdd(mapped.typeProps as never[])
    await db.templates.bulkAdd(mapped.templates as never[])
    await db.relationTypes.bulkAdd(mapped.relationTypes as never[])
    await db.relations.bulkAdd(mapped.relations as never[])
    await db.tags.bulkAdd(mapped.tags as never[])
    await db.itemTags.bulkAdd(mapped.itemTags as never[])
    await db.revisions.bulkAdd(mapped.revisions as never[])
    await db.media.bulkAdd(mapped.media as never[])
  })
  const counts = Object.fromEntries(Object.entries(mapped).filter(([k]) => k !== 'world').map(([k, v]) => [k, (v as unknown[]).length]))
  return { worldId: newWorld, name: finalWorld.name, counts, warnings, problems: await checkWorld(newWorld) }
}

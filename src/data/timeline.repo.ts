import { db } from './db'
import { itemsRepo } from './repos'
import { cardRepo } from './card.repo'
import { typesRepo } from './types.repo'
import { propsRepo } from './props.repo'
import { tagsRepo } from './tags.repo'
import { resolveTypeProps } from './resolve'
import { isDateValue, makeDateValue, normalizeDate } from './values'
import { uuid7 } from './id'
import type { Calendar, CardType, DateValue, FDate, Id, Item, PropertyDef, TypeProp } from './model'

export const EVENT_TYPE_NAME = 'Событие'
export const LINKS_PROP_NAME = 'Связанные карточки'

export type EventKind = 'event' | 'period'
export interface TimelineFilter { kinds: EventKind[]; tagIds: Id[] }
export interface SavedView { id: Id; name: string; filter: TimelineFilter }
export interface TimelineSettings {
  mode: 'axis' | 'month'
  center?: number
  zoom?: number
  month?: { year: number; month: number }
  filter: TimelineFilter
  views: SavedView[]
}
export interface TimelineEvent {
  id: Id
  title: string
  kind: EventKind
  date: DateValue
  start: number
  end: number
  tagIds: Id[]
  linked: Id[]
  hidden: boolean
}

export const emptyFilter = (): TimelineFilter => ({ kinds: [], tagIds: [] })
export const defaultSettings = (): TimelineSettings => ({ mode: 'axis', filter: emptyFilter(), views: [] })

const isKind = (k: unknown): k is EventKind => k === 'event' || k === 'period'
function cleanFilter(f: Partial<TimelineFilter> | undefined): TimelineFilter {
  return { kinds: Array.isArray(f?.kinds) ? f.kinds.filter(isKind) : [], tagIds: Array.isArray(f?.tagIds) ? f.tagIds.filter(x => typeof x === 'string') : [] }
}

export async function mainCalendar(worldId: Id): Promise<Calendar> {
  const world = await db.worlds.get(worldId)
  const cal = world ? await db.calendars.get(world.mainCalendarId) : undefined
  if (!cal) throw new Error('Основной календарь мира не найден')
  return cal
}

export async function getSettings(timelineId: Id): Promise<TimelineSettings> {
  const rec = await db.itemData.get(timelineId)
  const raw = (rec?.data ?? {}) as Partial<TimelineSettings>
  const month = raw.month && Number.isInteger(raw.month.year) && Number.isInteger(raw.month.month) ? raw.month : undefined
  return {
    mode: raw.mode === 'month' ? 'month' : 'axis',
    center: typeof raw.center === 'number' ? raw.center : undefined,
    zoom: typeof raw.zoom === 'number' ? raw.zoom : undefined,
    month,
    filter: cleanFilter(raw.filter),
    views: Array.isArray(raw.views) ? raw.views.filter(v => v && typeof v.id === 'string' && typeof v.name === 'string').map(v => ({ id: v.id, name: v.name, filter: cleanFilter(v.filter) })) : [],
  }
}

async function requireTimeline(id: Id): Promise<Item> {
  const it = await db.items.get(id)
  if (!it || it.kind !== 'timeline') throw new Error('Хронология не найдена')
  return it
}

export async function saveSettings(timelineId: Id, patch: Partial<TimelineSettings>): Promise<TimelineSettings> {
  await requireTimeline(timelineId)
  const next = { ...(await getSettings(timelineId)), ...patch }
  await db.itemData.put({ itemId: timelineId, data: next })
  return next
}

export async function saveView(timelineId: Id, name: string, filter: TimelineFilter): Promise<SavedView> {
  const title = name.trim()
  if (!title) throw new Error('Название вида не может быть пустым')
  const settings = await getSettings(timelineId)
  const view: SavedView = { id: uuid7(), name: title, filter: cleanFilter(filter) }
  await saveSettings(timelineId, { views: [...settings.views, view] })
  return view
}

export async function deleteView(timelineId: Id, viewId: Id) {
  const settings = await getSettings(timelineId)
  await saveSettings(timelineId, { views: settings.views.filter(v => v.id !== viewId) })
}

export function applyFilter(events: TimelineEvent[], f: TimelineFilter): TimelineEvent[] {
  return events.filter(e => (f.kinds.length === 0 || f.kinds.includes(e.kind)) && (f.tagIds.length === 0 || e.tagIds.some(t => f.tagIds.includes(t))))
}

interface Context { types: CardType[]; defs: PropertyDef[]; typeProps: TypeProp[] }
async function context(worldId: Id): Promise<Context> {
  const [types, defs, typeProps] = await Promise.all([typesRepo.listActive(worldId), propsRepo.listActive(worldId), db.typeProps.toArray()])
  return { types, defs, typeProps }
}

function eventTypeIds(types: CardType[]): Set<Id> {
  const out = new Set<Id>(types.filter(t => t.name.trim().toLowerCase() === EVENT_TYPE_NAME.toLowerCase()).map(t => t.id))
  let grew = true
  while (grew) {
    grew = false
    for (const t of types) if (t.parentId && out.has(t.parentId) && !out.has(t.id)) { out.add(t.id); grew = true }
  }
  return out
}

export async function ensureEventType(worldId: Id): Promise<{ typeId: Id; dateDefId: Id }> {
  let ctx = await context(worldId)
  let type = ctx.types.find(t => t.name.trim().toLowerCase() === EVENT_TYPE_NAME.toLowerCase() && !t.parentId) ?? ctx.types.find(t => t.name.trim().toLowerCase() === EVENT_TYPE_NAME.toLowerCase())
  if (!type) { type = await typesRepo.create(worldId, EVENT_TYPE_NAME); ctx = await context(worldId) }
  const existing = resolveTypeProps(type.id, ctx.types, ctx.defs, ctx.typeProps).find(r => r.def.type === 'date')
  if (existing) return { typeId: type.id, dateDefId: existing.def.id }
  const free = ctx.defs.find(d => d.type === 'date' && d.scope === 'global' && d.name === 'Дата')
  const def = free ?? await propsRepo.create(worldId, { name: 'Дата', type: 'date', config: { range: true }, scope: 'global' })
  await propsRepo.attach(type.id, def.id)
  return { typeId: type.id, dateDefId: def.id }
}

async function ensureLinkProp(worldId: Id, typeId: Id): Promise<Id> {
  const ctx = await context(worldId)
  const attached = resolveTypeProps(typeId, ctx.types, ctx.defs, ctx.typeProps).find(r => r.def.type === 'links' && r.def.name === LINKS_PROP_NAME)
  if (attached) return attached.def.id
  const free = ctx.defs.find(d => d.type === 'links' && d.scope === 'global' && d.name === LINKS_PROP_NAME)
  const def = free ?? await propsRepo.create(worldId, { name: LINKS_PROP_NAME, type: 'links', scope: 'global' })
  await propsRepo.attach(typeId, def.id)
  return def.id
}

export async function listEvents(worldId: Id): Promise<TimelineEvent[]> {
  const ctx = await context(worldId)
  const ids = eventTypeIds(ctx.types)
  if (ids.size === 0) return []
  const cards = (await itemsRepo.listActive(worldId)).filter(i => i.kind === 'card' && i.typeId && ids.has(i.typeId))
  const tags = await tagsRepo.forItems(cards.map(c => c.id))
  const out: TimelineEvent[] = []
  for (const c of cards) {
    const resolved = resolveTypeProps(c.typeId!, ctx.types, ctx.defs, ctx.typeProps)
    const dateDef = resolved.find(r => r.def.type === 'date')
    const value = dateDef ? c.props[dateDef.def.id] : undefined
    if (!isDateValue(value)) continue
    const linkDef = resolved.find(r => r.def.type === 'links' && r.def.name === LINKS_PROP_NAME)
    const links = linkDef ? c.props[linkDef.def.id] : undefined
    out.push({
      id: c.id, title: c.title, kind: value.endDate ? 'period' : 'event', date: value, start: value.key, end: value.endKey ?? value.key,
      tagIds: tags.get(c.id) ?? [], linked: Array.isArray(links) ? links.filter((x): x is string => typeof x === 'string') : [], hidden: !!c.hiddenFromWiki,
    })
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end || a.title.localeCompare(b.title, 'ru'))
}

function buildValue(cal: Calendar, date: FDate, endDate?: FDate): DateValue {
  const start = normalizeDate(cal, date)
  const end = endDate ? normalizeDate(cal, { ...endDate, precision: start.precision }) : undefined
  return makeDateValue(cal, start, end)
}

export async function createEvent(worldId: Id, input: { title?: string; date: FDate; endDate?: FDate; parentId?: Id | null }): Promise<Item> {
  const cal = await db.calendars.get(input.date.calendarId)
  if (!cal || cal.worldId !== worldId) throw new Error('Календарь не найден')
  const value = buildValue(cal, input.date, input.endDate)
  const { typeId, dateDefId } = await ensureEventType(worldId)
  const title = input.title?.trim() || (input.endDate ? 'Новый период' : 'Новое событие')
  const card = await cardRepo.create(worldId, title, typeId, input.parentId ?? null)
  await itemsRepo.update(card.id, { props: { ...card.props, [dateDefId]: value } })
  return (await db.items.get(card.id)) ?? card
}

async function requireEventCard(eventId: Id): Promise<{ card: Item; ctx: Context; dateDefId: Id }> {
  const card = await db.items.get(eventId)
  if (!card || card.kind !== 'card' || !card.typeId) throw new Error('Событие не найдено')
  const ctx = await context(card.worldId)
  const dateDef = resolveTypeProps(card.typeId, ctx.types, ctx.defs, ctx.typeProps).find(r => r.def.type === 'date')
  if (!dateDef) throw new Error('У типа события нет свойства даты')
  return { card, ctx, dateDefId: dateDef.def.id }
}

export async function setEventDate(eventId: Id, date: FDate, endDate?: FDate) {
  const { card, dateDefId } = await requireEventCard(eventId)
  const cal = await db.calendars.get(date.calendarId)
  if (!cal || cal.worldId !== card.worldId) throw new Error('Календарь не найден')
  await itemsRepo.update(eventId, { props: { ...card.props, [dateDefId]: buildValue(cal, date, endDate) } })
}

export async function setLinkedCards(eventId: Id, cardIds: Id[]) {
  const { card } = await requireEventCard(eventId)
  const found = (await db.items.bulkGet([...new Set(cardIds)])).filter((i): i is Item => !!i && i.kind === 'card' && !i.archivedAt && i.id !== eventId && i.worldId === card.worldId)
  const defId = await ensureLinkProp(card.worldId, card.typeId!)
  const fresh = (await db.items.get(eventId))!
  await itemsRepo.update(eventId, { props: { ...fresh.props, [defId]: found.map(i => i.id) } })
}

export async function setEventTags(eventId: Id, tagIds: Id[]) {
  await requireEventCard(eventId)
  await tagsRepo.setForItem(eventId, tagIds)
}

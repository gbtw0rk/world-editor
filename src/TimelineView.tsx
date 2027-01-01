import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { itemsRepo } from './data/repos'
import { cardRepo } from './data/card.repo'
import { tagsRepo } from './data/tags.repo'
import { daysInMonth, fromDayNumber } from './data/calendar'
import { applyFilter, createEvent, deleteView, emptyFilter, getSettings, listEvents, mainCalendar, saveSettings, saveView, setEventDate, setEventTags, setLinkedCards } from './data/timeline.repo'
import type { TimelineEvent, TimelineFilter, TimelineSettings } from './data/timeline.repo'
import type { Calendar, FDate, Id, Item, Precision, Tag } from './data/model'
import { PRECISION_LABEL, SCALE_LABEL, SCALE_ORDER, SCALE_PRECISION, SCALE_ZOOM, assignLanes, currentScale, dateFromKey, eventsOnDay, fitView, formatDate, formatYear, keyAt, localKey, monthGrid, shiftMonth, ticksFor, xOf, zoomAround } from './timelineLayout'
import type { Scale } from './timelineLayout'

type Tool = 'select' | 'pan'
type Menu = 'add' | 'views' | null
interface View { center: number; zoom: number }

const LANE_H = 32
const LABEL_PX = 150
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)

function DateFields({ cal, value, precision, label, onChange }: { cal: Calendar; value: FDate; precision: Precision; label: string; onChange: (d: FDate) => void }) {
  const set = (patch: Partial<FDate>) => onChange({ ...value, ...patch })
  const num = (v: string) => (v.trim() === '' ? NaN : Number(v))
  const minutes = value.minutes ?? 0
  return (
    <fieldset className="tl-date">
      <legend className="muted small">{label}</legend>
      <div className="line wrap">
        <input className="field num" type="number" aria-label={label + ': год'} value={Number.isNaN(value.year) ? '' : value.year} onChange={e => set({ year: num(e.target.value) })} />
        {precision !== 'year' && (
          <select className="field" aria-label={label + ': месяц'} value={value.month ?? 1} onChange={e => set({ month: Number(e.target.value) })}>
            {cal.months.map((m, i) => <option key={i} value={i + 1}>{m.name}</option>)}
          </select>
        )}
        {(precision === 'day' || precision === 'time') && (
          <input className="field num" type="number" min={1} max={daysInMonth(cal, value.year || 1, value.month ?? 1)} aria-label={label + ': день'} value={Number.isNaN(value.day ?? 1) ? '' : value.day ?? 1} onChange={e => set({ day: num(e.target.value) })} />
        )}
        {precision === 'time' && (
          <>
            <input className="field num" type="number" min={0} max={cal.hoursPerDay - 1} aria-label={label + ': часы'} value={Math.floor(minutes / cal.minutesPerHour)} onChange={e => set({ minutes: Number(e.target.value) * cal.minutesPerHour + (minutes % cal.minutesPerHour) })} />
            <input className="field num" type="number" min={0} max={cal.minutesPerHour - 1} aria-label={label + ': минуты'} value={minutes % cal.minutesPerHour} onChange={e => set({ minutes: Math.floor(minutes / cal.minutesPerHour) * cal.minutesPerHour + Number(e.target.value) })} />
          </>
        )}
      </div>
    </fieldset>
  )
}

function EventPanel({ worldId, cal, event, tags, onClose, onOpenCard, onChanged }: {
  worldId: Id; cal: Calendar; event: TimelineEvent; tags: Tag[]; onClose: () => void; onOpenCard: (id: Id) => void; onChanged: () => Promise<void>
}) {
  const [precision, setPrecision] = useState<Precision>(event.date.date.precision)
  const [start, setStart] = useState<FDate>(event.date.date)
  const [end, setEnd] = useState<FDate | null>(event.date.endDate ?? null)
  const [error, setError] = useState('')
  const [cards, setCards] = useState<Item[]>([])
  const [query, setQuery] = useState(''), [tagDraft, setTagDraft] = useState('')
  useEffect(() => { void itemsRepo.listActive(worldId).then(list => setCards(list.filter(i => i.kind === 'card' && i.id !== event.id))) }, [worldId, event.id])

  const run = async (fn: () => Promise<unknown>) => {
    setError('')
    try { await fn() } catch (e) { setError((e as Error).message) }
    await onChanged()
  }
  const changePrecision = (p: Precision) => {
    setPrecision(p)
    const widen = (d: FDate): FDate => ({ ...d, precision: p, month: d.month ?? 1, day: d.day ?? 1, minutes: d.minutes ?? 0 })
    setStart(widen(start)); if (end) setEnd(widen(end))
  }
  const dirty = JSON.stringify([start, end, precision]) !== JSON.stringify([event.date.date, event.date.endDate ?? null, event.date.date.precision])
  const byId = new Map(cards.map(c => [c.id, c]))
  const matches = query.trim() ? cards.filter(c => !event.linked.includes(c.id) && c.title.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6) : []
  const tagById = new Map(tags.map(t => [t.id, t]))
  const addTag = () => {
    const name = tagDraft.trim()
    setTagDraft('')
    if (name) void run(async () => { const t = await tagsRepo.findOrCreate(worldId, name); await setEventTags(event.id, [...new Set([...event.tagIds, t.id])]) })
  }
  return (
    <aside className="tl-panel glass" aria-label="Событие">
      <div className="line">
        <input className="tl-title" key={event.id + ':' + event.title} defaultValue={event.title} aria-label="Название события"
          onBlur={e => { const v = e.target.value.trim(); if (v && v !== event.title) void run(() => itemsRepo.update(event.id, { title: v })); else e.target.value = event.title }}
          onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        <button className="sq" aria-label="Закрыть" onClick={onClose}>✕</button>
      </div>
      <p className="muted small">{event.kind === 'period' ? 'Период' : 'Событие'}: {formatDate(cal, event.date.date)}{event.date.endDate ? ' — ' + formatDate(cal, event.date.endDate) : ''}</p>

      <label className="muted small">Точность
        <select className="field" aria-label="Точность даты" value={precision} onChange={e => changePrecision(e.target.value as Precision)}>
          {(Object.keys(PRECISION_LABEL) as Precision[]).map(p => <option key={p} value={p}>{PRECISION_LABEL[p]}</option>)}
        </select>
      </label>
      <DateFields cal={cal} value={start} precision={precision} label="Начало" onChange={setStart} />
      <label className="check"><input type="checkbox" checked={!!end} onChange={e => setEnd(e.target.checked ? { ...start } : null)} />Период (есть дата окончания)</label>
      {end && <DateFields cal={cal} value={end} precision={precision} label="Окончание" onChange={setEnd} />}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="line"><button className="go" disabled={!dirty} onClick={() => void run(() => setEventDate(event.id, { ...start, precision }, end ? { ...end, precision } : undefined))}>Сохранить дату</button></div>

      <div className="tl-sec">
        <b className="small muted">Связанные карточки</b>
        <div className="line wrap">
          {event.linked.length === 0 && <span className="muted small">Пока нет</span>}
          {event.linked.map(id => (
            <span key={id} className="alias">
              <button className="linkbtn" onClick={() => byId.has(id) && onOpenCard(id)}>{byId.get(id)?.title ?? 'Карточка удалена'}</button>
              <button aria-label={'Отвязать: ' + (byId.get(id)?.title ?? '')} onClick={() => void run(() => setLinkedCards(event.id, event.linked.filter(x => x !== id)))}>✕</button>
            </span>
          ))}
        </div>
        <input className="field" placeholder="Привязать карточку…" aria-label="Привязать карточку" value={query} onChange={e => setQuery(e.target.value)} />
        {matches.map(c => <button key={c.id} className="prow-btn" onClick={() => { setQuery(''); void run(() => setLinkedCards(event.id, [...event.linked, c.id])) }}>{c.title}</button>)}
      </div>

      <div className="tl-sec">
        <b className="small muted">Теги</b>
        <div className="line wrap">
          {event.tagIds.length === 0 && <span className="muted small">Тегов пока нет</span>}
          {event.tagIds.map(id => (
            <span key={id} className="alias">{tagById.get(id)?.name ?? '…'}<button aria-label={'Убрать тег ' + (tagById.get(id)?.name ?? '')} onClick={() => void run(() => setEventTags(event.id, event.tagIds.filter(x => x !== id)))}>✕</button></span>
          ))}
        </div>
        <input className="field" list="tl-tags" placeholder="Добавить тег…" aria-label="Добавить тег" value={tagDraft} onChange={e => setTagDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag() } }} />
        <datalist id="tl-tags">{tags.map(t => <option key={t.id} value={t.name} />)}</datalist>
      </div>

      <label className="check"><input type="checkbox" checked={event.hidden} onChange={e => void run(() => cardRepo.setHiddenFromWiki(event.id, e.target.checked))} />Скрыть из вики</label>
      <div className="line">
        <button className="ghost" onClick={() => onOpenCard(event.id)}>Открыть карточку</button>
        <span className="spacer" />
        <button className="ghost danger" onClick={() => void run(async () => { await itemsRepo.archive(event.id); onClose() })}>В архив</button>
      </div>
    </aside>
  )
}

export function TimelineView({ worldId, itemId, onOpenCard, onChanged }: { worldId: Id; itemId: Id; onOpenCard: (id: Id) => void; onChanged: () => void }) {
  const [cal, setCal] = useState<Calendar | null>(null)
  const [events, setEvents] = useState<TimelineEvent[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [settings, setSettings] = useState<TimelineSettings | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [size, setSize] = useState({ w: 900, h: 520 })
  const [selected, setSelected] = useState<Id | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [menu, setMenu] = useState<Menu>(null)
  const [error, setError] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const viewRef = useRef<View | null>(null)
  const timer = useRef<number>(0)
  const drag = useRef<{ x: number; center: number } | null>(null)
  viewRef.current = view

  const load = useCallback(async () => {
    const [c, ev, tg, st] = await Promise.all([mainCalendar(worldId), listEvents(worldId), tagsRepo.list(worldId), getSettings(itemId)])
    setCal(c); setEvents(ev); setTags(tg); setSettings(st)
    setView(v => v ?? (st.center !== undefined && st.zoom !== undefined ? { center: st.center, zoom: st.zoom } : fitView(c, applyFilter(ev, st.filter), box.current?.clientWidth ?? 900)))
  }, [worldId, itemId])
  useEffect(() => { void load().catch(e => setError((e as Error).message)) }, [load])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scheduleSave = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { const v = viewRef.current; if (v) void saveSettings(itemId, { center: v.center, zoom: v.zoom }) }, 400)
  }, [itemId])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const commit = useCallback((v: View) => { setView(v); scheduleSave() }, [scheduleSave])
  const patch = useCallback((p: Partial<TimelineSettings>) => { setSettings(s => (s ? { ...s, ...p } : s)); void saveSettings(itemId, p) }, [itemId])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const cur = viewRef.current
      if (cur) commit(zoomAround(cur.center, cur.zoom, Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, el.clientWidth))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [commit, cal])

  const filtered = useMemo(() => (settings ? applyFilter(events, settings.filter) : []), [events, settings])
  const lanes = useMemo(() => (view ? assignLanes(filtered.map(e => ({ id: e.id, start: e.start, end: e.end, labelDays: LABEL_PX / view.zoom })), 6 / view.zoom) : new Map<Id, number>()), [filtered, view])
  const refresh = useCallback(async () => { await load(); onChanged() }, [load, onChanged])
  const selectedEvent = events.find(e => e.id === selected) ?? null

  const addAt = async (kind: 'event' | 'period', key: number, precision?: Precision) => {
    if (!cal || !view) return
    setMenu(null); setError('')
    const p = precision ?? SCALE_PRECISION[currentScale(view.zoom)]
    const startDate = dateFromKey(cal, key, p)
    const endDate = kind === 'period' ? dateFromKey(cal, key + Math.max(1, 120 / view.zoom), p) : undefined
    try {
      const card = await createEvent(worldId, { date: startDate, endDate })
      await refresh()
      setSelected(card.id)
    } catch (e) { setError((e as Error).message) }
  }

  if (!cal || !view || !settings) return <div className="tl" ref={box} aria-busy="true">{error && <p className="err" role="alert">{error}</p>}</div>

  const { center, zoom } = view
  const w = size.w, axisY = Math.round(size.h * 0.68)
  const monthMode = settings.mode === 'month'
  const anchorMonth = settings.month ?? (() => { const d = fromDayNumber(cal, Math.floor(localKey(cal, center))); return { year: d.year, month: d.month } })()
  const scale = currentScale(zoom)
  const ticks = monthMode ? [] : ticksFor(cal, keyAt(0, center, zoom, w), keyAt(w, center, zoom, w), zoom)

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (monthMode || e.button !== 0) return
    if ((e.target as HTMLElement).closest('.tl-ev,.tl-dock,.tl-pop,.tl-panel')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, center }
    setSelected(null); setMenu(null)
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d) commit({ zoom, center: d.center - (e.clientX - d.x) / zoom })
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isTyping(e.target)) return
    const step = (0.15 * w) / zoom
    if (e.key === 'ArrowLeft' && !monthMode) commit({ zoom, center: center - step })
    else if (e.key === 'ArrowRight' && !monthMode) commit({ zoom, center: center + step })
    else if ((e.key === '+' || e.key === '=') && !monthMode) commit(zoomAround(center, zoom, 1.4, w / 2, w))
    else if (e.key === '-' && !monthMode) commit(zoomAround(center, zoom, 1 / 1.4, w / 2, w))
    else if (e.key.toLowerCase() === 'e') void addAt('event', center)
    else if (e.key.toLowerCase() === 'p') void addAt('period', center)
    else if (e.key === 'Escape') { setSelected(null); setMenu(null) }
  }
  const setScale = (s: Scale) => commit({ center, zoom: SCALE_ZOOM[s] })
  const setFilter = (filter: TimelineFilter) => patch({ filter })
  const toggleKind = (k: 'event' | 'period') => setFilter({ ...settings.filter, kinds: settings.filter.kinds.includes(k) ? settings.filter.kinds.filter(x => x !== k) : [...settings.filter.kinds, k] })
  const toggleTag = (id: Id) => setFilter({ ...settings.filter, tagIds: settings.filter.tagIds.includes(id) ? settings.filter.tagIds.filter(x => x !== id) : [...settings.filter.tagIds, id] })
  const filtering = settings.filter.kinds.length + settings.filter.tagIds.length > 0
  const setMonth = (d: number) => patch({ month: shiftMonth(cal, anchorMonth.year, anchorMonth.month, d) })

  return (
    <div className={'tl' + (tool === 'pan' ? ' pan' : '') + (monthMode ? ' monthmode' : '')} ref={box} tabIndex={0} aria-label="Хронология" onKeyDown={onKey}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={() => { drag.current = null }}
      onDoubleClick={e => { if (!monthMode && !(e.target as HTMLElement).closest('.tl-ev,.tl-dock,.tl-pop,.tl-panel')) void addAt('event', keyAt(e.clientX - e.currentTarget.getBoundingClientRect().left, center, zoom, w)) }}>
      {!monthMode && (
        <>
          <div className="tl-axis" style={{ top: axisY }} />
          {ticks.map(t => {
            const x = xOf(t.key, center, zoom, w)
            return <div key={t.key} className={'tick' + (t.major ? ' major' : '')} style={{ left: x, top: axisY }}><i /><span>{t.label}</span>{t.sub && <small>{t.sub}</small>}</div>
          })}
          {filtered.map(e => {
            const x0 = xOf(e.start, center, zoom, w), x1 = xOf(e.end, center, zoom, w)
            if (x1 < -LABEL_PX || x0 > w + LABEL_PX) return null
            const y = axisY - 48 - (lanes.get(e.id) ?? 0) * LANE_H
            const period = e.kind === 'period'
            return (
              <div key={e.id}>
                <i className="tl-stem" style={{ left: x0, top: y + 26, height: Math.max(0, axisY - y - 26) }} />
                <button className={'tl-ev' + (period ? ' period' : '') + (selected === e.id ? ' sel' : '')} style={{ left: x0, top: y, width: period ? Math.max(x1 - x0, 12) : undefined }}
                  aria-label={e.title + ', ' + formatDate(cal, e.date.date)} aria-pressed={selected === e.id} title={e.title + ': ' + formatDate(cal, e.date.date) + (e.date.endDate ? ' — ' + formatDate(cal, e.date.endDate) : '')}
                  onClick={() => setSelected(selected === e.id ? null : e.id)}>
                  <span>{e.title}</span>
                </button>
              </div>
            )
          })}
          {filtered.length === 0 && <p className="tl-empty muted">{events.length === 0 ? 'Событий пока нет. Нажмите E или дважды щёлкните по оси.' : 'Под фильтр ничего не подходит.'}</p>}
        </>
      )}

      {monthMode && (() => {
        const grid = monthGrid(cal, anchorMonth.year, anchorMonth.month)
        const n = cal.weekdays.length
        return (
          <div className={'tl-month' + (selectedEvent ? ' shifted' : '')}>
            <div className="tl-mhead">
              <button className="sq" aria-label="Предыдущий месяц" onClick={() => setMonth(-1)}>‹</button>
              <b>{cal.months[anchorMonth.month - 1].name} {formatYear(cal, anchorMonth.year)}</b>
              <button className="sq" aria-label="Следующий месяц" onClick={() => setMonth(1)}>›</button>
            </div>
            <div className="tl-wk" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>{cal.weekdays.map((d, i) => <span key={i} title={d}>{d.slice(0, 3)}</span>)}</div>
            <div className="tl-grid" style={{ gridTemplateColumns: `repeat(${n}, 1fr)`, gridTemplateRows: `repeat(${grid.length}, 1fr)` }}>
              {grid.flat().map(c => {
                const here = eventsOnDay(filtered, c.key)
                return (
                  <div key={c.key} className={'tl-cell' + (c.inMonth ? '' : ' out')} onDoubleClick={() => void addAt('event', c.key, 'day')}>
                    <span className="d">{c.day}</span>
                    {here.slice(0, 3).map(e => <button key={e.id} className={'tl-chip' + (selected === e.id ? ' sel' : '')} onClick={() => setSelected(selected === e.id ? null : e.id)}>{e.title}</button>)}
                    {here.length > 3 && <span className="muted small">ещё {here.length - 3}</span>}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {error && <p className="err tl-error" role="alert">{error}</p>}

      {menu === 'add' && (
        <div className="tl-pop glass" role="menu" aria-label="Добавить">
          <button role="menuitem" className="tl-opt" onClick={() => void addAt('event', center)}><b>Событие <kbd>E</kbd></b><span className="muted small">Один момент времени</span></button>
          <button role="menuitem" className="tl-opt" onClick={() => void addAt('period', center)}><b>Период <kbd>P</kbd></b><span className="muted small">Более длительный период времени</span></button>
        </div>
      )}
      {menu === 'views' && (
        <div className="tl-pop glass" role="dialog" aria-label="Виды">
          <b>Виды</b>
          <button className={'prow-btn' + (!filtering ? ' on' : '')} onClick={() => setFilter(emptyFilter())}>Все события и периоды</button>
          {settings.views.map(v => (
            <div key={v.id} className="line">
              <button className="prow-btn" style={{ flex: 1 }} onClick={() => setFilter(v.filter)}>{v.name}</button>
              <button className="more shown" aria-label={'Удалить вид ' + v.name} onClick={() => { setSettings(s => (s ? { ...s, views: s.views.filter(x => x.id !== v.id) } : s)); void deleteView(itemId, v.id) }}>✕</button>
            </div>
          ))}
          <div className="line"><b className="small muted">Фильтры</b><span className="spacer" />{filtering && <button className="lk" onClick={() => setFilter(emptyFilter())}>Очистить</button>}</div>
          <label className="check"><input type="checkbox" checked={settings.filter.kinds.includes('event')} onChange={() => toggleKind('event')} />События</label>
          <label className="check"><input type="checkbox" checked={settings.filter.kinds.includes('period')} onChange={() => toggleKind('period')} />Периоды</label>
          {tags.map(t => <label key={t.id} className="check"><input type="checkbox" checked={settings.filter.tagIds.includes(t.id)} onChange={() => toggleTag(t.id)} />{t.name}</label>)}
          {tags.length === 0 && <span className="muted small">Тегов пока нет: их можно добавить в окне события.</span>}
          <button className="ghost" disabled={!filtering} onClick={() => { const name = window.prompt('Название вида'); if (name?.trim()) void saveView(itemId, name, settings.filter).then(v => setSettings(s => (s ? { ...s, views: [...s.views, v] } : s))).catch(e => setError((e as Error).message)) }}>Сохранить как вид</button>
        </div>
      )}

      <div className="tl-dock glass" role="toolbar" aria-label="Инструменты хронологии">
        <button className={'sq' + (tool === 'select' ? ' marked' : '')} aria-label="Выбрать" aria-pressed={tool === 'select'} onClick={() => setTool('select')}>▷</button>
        <button className={'sq' + (tool === 'pan' ? ' marked' : '')} aria-label="Рука" aria-pressed={tool === 'pan'} onClick={() => setTool('pan')}>✥</button>
        <button className="pill primary" aria-expanded={menu === 'add'} onClick={() => setMenu(menu === 'add' ? null : 'add')}>＋ Добавить</button>
        <button className={'sq' + (filtering ? ' marked' : '')} aria-label="Виды и фильтры" aria-expanded={menu === 'views'} onClick={() => setMenu(menu === 'views' ? null : 'views')}>⇅</button>
        <span className="tl-sep" />
        {!monthMode && SCALE_ORDER.map(s => <button key={s} className={'chip' + (scale === s ? ' on' : '')} aria-pressed={scale === s} onClick={() => setScale(s)}>{SCALE_LABEL[s]}</button>)}
        <span className="tl-sep" />
        <button className={'chip' + (!monthMode ? ' on' : '')} aria-pressed={!monthMode} onClick={() => patch({ mode: 'axis' })}>Шкала</button>
        <button className={'chip' + (monthMode ? ' on' : '')} aria-pressed={monthMode} onClick={() => patch({ mode: 'month', month: settings.month ?? anchorMonth })}>Календарь</button>
      </div>

      {selectedEvent && <EventPanel key={selectedEvent.id} worldId={worldId} cal={cal} event={selectedEvent} tags={tags} onClose={() => setSelected(null)} onOpenCard={onOpenCard} onChanged={refresh} />}
    </div>
  )
}

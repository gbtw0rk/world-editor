import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { db } from './data/db'
import { itemsRepo } from './data/repos'
import { typesRepo } from './data/types.repo'
import { propsRepo } from './data/props.repo'
import { resolveTypeProps, splitProps } from './data/resolve'
import { makeDateValue, isDateValue } from './data/values'
import { defaultTitle, cardRepo } from './data/card.repo'
import { templatesRepo } from './data/templates.repo'
import { TemplatesSection } from './TemplatesUI'
import type { Calendar, CardType, DateValue, FDate, Id, Item, PropertyDef, PropType, Template, TypeProp } from './data/model'

export const PROP_LABEL: Record<PropType, string> = {
  text: 'Текст', longtext: 'Длинный текст', number: 'Число', date: 'Дата', select: 'Выбрать', multiselect: 'Множественный выбор',
  bool: 'Переключатель', link: 'Ссылка на карточку', links: 'Ссылки', url: 'Внешняя ссылка', color: 'Цвет', file: 'Файл',
}
const CREATABLE: PropType[] = ['text', 'longtext', 'number', 'date', 'select', 'multiselect', 'bool', 'links', 'link', 'url', 'color']

export function useCatalog(worldId: Id) {
  const [c, setC] = useState({ types: [] as CardType[], archTypes: [] as CardType[], props: [] as PropertyDef[], archProps: [] as PropertyDef[], typeProps: [] as TypeProp[], templates: [] as Template[], archTemplates: [] as Template[] })
  const reload = useCallback(async () => {
    const [types, archTypes, props, archProps, typeProps, templates, archTemplates] = await Promise.all([typesRepo.listActive(worldId), typesRepo.listArchive(worldId), propsRepo.listActive(worldId), propsRepo.listArchive(worldId), db.typeProps.toArray(), templatesRepo.listActive(worldId), templatesRepo.listArchive(worldId)])
    setC({ types, archTypes, props, archProps, typeProps, templates, archTemplates })
  }, [worldId])
  useEffect(() => { void reload() }, [reload])
  return { ...c, reload }
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [onClose])
  return (
    <div className="modal-back" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={'modal glass' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><b>{title}</b><button className="sq" aria-label="Закрыть" onClick={onClose}>✕</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

function groups(types: CardType[]) {
  const ids = new Set(types.map(t => t.id))
  const kids = (id: Id): CardType[] => types.filter(t => t.parentId === id).flatMap(t => [t, ...kids(t.id)])
  return types.filter(t => !t.parentId || !ids.has(t.parentId)).map(root => ({ root, subs: kids(root.id) }))
}
const typeName = (types: CardType[], id?: Id) => types.find(t => t.id === id)?.name ?? 'Без типа'

export function NewCardDialog({ worldId, onClose, onCreated }: { worldId: Id; onClose: () => void; onCreated: (it: Item) => void }) {
  const cat = useCatalog(worldId)
  const [title, setTitle] = useState(''), [typeId, setTypeId] = useState<Id | ''>(''), [q, setQ] = useState('')
  const [recent, setRecent] = useState<Id[]>([]), [adding, setAdding] = useState(false), [newName, setNewName] = useState(''), [newParent, setNewParent] = useState<Id | ''>('')
  useEffect(() => {
    void db.items.where('worldId').equals(worldId).filter(i => !i.archivedAt && !!i.typeId).toArray().then(list => {
      setRecent([...new Set(list.sort((a, b) => b.updatedAt - a.updatedAt).map(i => i.typeId!))].slice(0, 4))
    })
  }, [worldId])
  const live = new Set(cat.types.map(t => t.id))
  const ql = q.trim().toLowerCase()
  const chip = (t: CardType) => <button type="button" key={t.id} className={'chip' + (typeId === t.id ? ' on' : '')} onClick={() => setTypeId(t.id)}>{t.name}</button>
  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    const chosen = cat.types.find(t => t.id === typeId)?.name
    onCreated(await cardRepo.create(worldId, title.trim() || defaultTitle(chosen), typeId || undefined))
  }
  const addType = async () => {
    if (!newName.trim()) return
    const t = await typesRepo.create(worldId, newName.trim(), newParent || null)
    await cat.reload(); setTypeId(t.id); setAdding(false); setNewName('')
  }
  return (
    <Modal title="Новая карточка" onClose={onClose}>
      <form onSubmit={create} className="form">
        <input className="field" autoFocus placeholder={defaultTitle(cat.types.find(t => t.id === typeId)?.name)} aria-label="Название карточки" value={title} onChange={e => setTitle(e.target.value)} />
        <div className="line"><b>Тип карточки</b><button type="button" className="ghost" onClick={() => setAdding(a => !a)}>＋ Создать новый тип</button></div>
        {adding && (
          <div className="line">
            <input className="field" placeholder="Название типа" value={newName} onChange={e => setNewName(e.target.value)} />
            <select className="field" value={newParent} onChange={e => setNewParent(e.target.value)} aria-label="Категория">
              <option value="">Новая категория</option>
              {cat.types.map(t => <option key={t.id} value={t.id}>В категорию: {t.name}</option>)}
            </select>
            <button type="button" className="pillbtn" onClick={() => void addType()}>Добавить</button>
          </div>
        )}
        <input className="field" placeholder="Найти тип…" value={q} onChange={e => setQ(e.target.value)} />
        {!ql && recent.filter(id => live.has(id)).length > 0 && (
          <div className="line wrap"><span className="muted">Недавние:</span>{recent.filter(id => live.has(id)).map(id => chip(cat.types.find(t => t.id === id)!))}</div>
        )}
        <div className="typelist">
          <div className="line wrap"><button type="button" className={'chip' + (typeId === '' ? ' on' : '')} onClick={() => setTypeId('')}>Без типа</button></div>
          {groups(cat.types).map(({ root, subs }) => {
            const all = [root, ...subs].filter(t => !ql || t.name.toLowerCase().includes(ql))
            return all.length > 0 && <div key={root.id} className="line wrap">{all.map(chip)}</div>
          })}
        </div>
        <button className="go">Создать карточку</button>
      </form>
    </Modal>
  )
}

export function PropertyForm({ onSubmit, label }: { onSubmit: (v: { name: string; type: PropType; config: Record<string, unknown> }) => Promise<void>; label: string }) {
  const [name, setName] = useState(''), [type, setType] = useState<PropType>('text'), [options, setOptions] = useState(''), [range, setRange] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const config: Record<string, unknown> = type === 'select' || type === 'multiselect' ? { options: options.split(',').map(s => s.trim()).filter(Boolean) } : type === 'date' ? { range } : {}
    await onSubmit({ name: name.trim(), type, config }); setName(''); setOptions(''); setRange(false)
  }
  return (
    <form className="line wrap" onSubmit={e => void submit(e)}>
      <input className="field" placeholder="Название свойства" value={name} onChange={e => setName(e.target.value)} />
      <select className="field" value={type} aria-label="Тип значения" onChange={e => setType(e.target.value as PropType)}>{CREATABLE.map(t => <option key={t} value={t}>{PROP_LABEL[t]}</option>)}</select>
      {(type === 'select' || type === 'multiselect') && <input className="field" placeholder="Варианты через запятую" value={options} onChange={e => setOptions(e.target.value)} />}
      {type === 'date' && <label className="check"><input type="checkbox" checked={range} onChange={e => setRange(e.target.checked)} />Период</label>}
      <button className="pillbtn">{label}</button>
    </form>
  )
}

export function TypesPanel({ worldId }: { worldId: Id }) {
  const cat = useCatalog(worldId)
  const [tab, setTab] = useState<'types' | 'props'>('types')
  const [sel, setSel] = useState<Id | null>(null)
  const [del, setDel] = useState<{ type: CardType; cards: number; subtypes: number; localProps: number } | null>(null)
  const [moveTo, setMoveTo] = useState<Id | ''>('')
  const [attachId, setAttachId] = useState<Id | ''>('')
  const [cfg, setCfg] = useState<Id | null>(null)
  const [error, setError] = useState('')
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn() } catch (e) { setError((e as Error).message) } await cat.reload() }
  const current = cat.types.find(t => t.id === sel)
  const resolved = current ? resolveTypeProps(current.id, cat.types, cat.props, cat.typeProps) : []
  const ownIds = new Set(cat.typeProps.filter(tp => tp.typeId === sel).map(tp => tp.propertyId))
  const free = cat.props.filter(p => p.scope === 'global' && !resolved.some(r => r.def.id === p.id))
  const ownerName = (p: PropertyDef) => p.scope === 'global' ? 'глобальное' : 'у типа «' + typeName([...cat.types, ...cat.archTypes], p.ownerTypeId) + '»'

  const treeRows = (parent: Id | null, depth: number): ReactNode[] =>
    cat.types.filter(t => (t.parentId ?? null) === parent || (parent === null && t.parentId && !cat.types.some(p => p.id === t.parentId))).flatMap(t => [
      <div key={t.id} className={'trow' + (sel === t.id ? ' active' : '')} style={{ paddingLeft: 8 + depth * 16 }}>
        <button className="name" onClick={() => setSel(t.id)}>{t.name}</button>
        <button className="more" aria-label={'Добавить подтип в «' + t.name + '»'} title="Добавить подтип" onClick={() => { const n = window.prompt('Название подтипа'); if (n?.trim()) void run(() => typesRepo.create(worldId, n.trim(), t.id)) }}>＋</button>
      </div>,
      ...treeRows(t.id, depth + 1),
    ])

  const askDelete = async (t: CardType) => { setMoveTo(''); setDel({ type: t, ...(await typesRepo.impact(t.id)) }) }
  const askArchiveProp = async (p: PropertyDef) => {
    const u = await propsRepo.usage(p.id)
    const msg = u.types.length || u.cards
      ? `Свойство «${p.name}» используется в типах: ${u.types.length}, карточках: ${u.cards}. В архиве значения сохранятся (скрыты) и вернутся при восстановлении. Переместить в архив?`
      : `Переместить свойство «${p.name}» в архив?`
    if (window.confirm(msg)) await run(() => propsRepo.archive(p.id))
  }

  return (
    <div className="types-panel">
      <div className="seg-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'types'} className="tab" onClick={() => setTab('types')}>Типы</button>
        <button role="tab" aria-selected={tab === 'props'} className="tab" onClick={() => setTab('props')}>Свойства</button>
      </div>
      {error && <p className="err" role="alert">{error}</p>}

      {tab === 'types' && (
        <div className="split">
          <div className="pane">
            <div className="line"><b>Типы карточек</b><button className="ghost" onClick={() => { const n = window.prompt('Название категории'); if (n?.trim()) void run(() => typesRepo.create(worldId, n.trim())) }}>＋ Категория</button></div>
            {cat.types.length === 0 && <p className="muted">Типов нет.</p>}
            {treeRows(null, 0)}
            {cat.archTypes.length > 0 && <>
              <div className="line"><b className="muted">Архив типов</b></div>
              {cat.archTypes.map(t => (
                <div key={t.id} className="trow"><span className="name muted">{t.name}</span>
                  <button className="more shown" aria-label="Восстановить" onClick={() => void run(() => typesRepo.restore(t.id))}>↩</button>
                  <button className="more shown" aria-label="Удалить навсегда" onClick={() => { if (window.confirm(`Удалить тип «${t.name}» навсегда? Его локальные свойства и их значения в карточках будут удалены.`)) void run(() => typesRepo.deletePermanently(t.id)) }}>✕</button>
                </div>
              ))}
            </>}
          </div>
          <div className="pane">
            {!current ? <p className="muted">Выберите тип слева.</p> : <>
              <div className="line">
                <input className="field" key={current.id} defaultValue={current.name} aria-label="Название типа" onBlur={e => { const v = e.target.value.trim(); if (v && v !== current.name) void run(() => typesRepo.update(current.id, { name: v })) }} />
                <button className="ghost" onClick={() => void askDelete(current)}>Удалить…</button>
              </div>
              <div className="line"><b>Свойства типа</b></div>
              {resolved.length === 0 && <p className="muted">Свойств нет.</p>}
              {resolved.map(r => {
                const mine = resolved.filter(x => x.inheritedFrom === current.id)
                const idx = mine.findIndex(x => x.def.id === r.def.id)
                const move = (delta: -1 | 1) => {
                  const ids = mine.map(x => x.def.id)
                  ;[ids[idx], ids[idx + delta]] = [ids[idx + delta], ids[idx]]
                  void run(() => propsRepo.reorder(current.id, ids))
                }
                const tunable = ['select', 'multiselect', 'number', 'date'].includes(r.def.type)
                return (
                  <div key={r.def.id}>
                    <div className="trow">
                      <span className="name">{r.def.name} <span className="muted">· {PROP_LABEL[r.def.type]}{r.inheritedFrom !== current.id ? ' · от «' + typeName(cat.types, r.inheritedFrom) + '»' : ''}{Object.keys(r.overrides).length ? ' · настроено' : ''}</span></span>
                      {idx >= 0 && <>
                        <button className="more shown" aria-label={'Поднять свойство ' + r.def.name} disabled={idx === 0} onClick={() => move(-1)}>↑</button>
                        <button className="more shown" aria-label={'Опустить свойство ' + r.def.name} disabled={idx === mine.length - 1} onClick={() => move(1)}>↓</button>
                      </>}
                      {tunable && <button className="more shown" aria-expanded={cfg === r.def.id} onClick={() => setCfg(cfg === r.def.id ? null : r.def.id)}>Настроить</button>}
                      {ownIds.has(r.def.id) && <button className="more shown" aria-label="Убрать из типа" title="Убрать из типа (значения сохранятся скрытыми)" onClick={() => void run(() => propsRepo.detach(current.id, r.def.id))}>✕</button>}
                    </div>
                    {cfg === r.def.id && <PropOverride key={r.def.id + ':' + JSON.stringify(r.overrides)} def={r.def} overrides={r.overrides} onSave={o => { setCfg(null); void run(() => propsRepo.setOverrides(current.id, r.def.id, o)) }} />}
                  </div>
                )
              })}
              {free.length > 0 && (
                <div className="line">
                  <select className="field" value={attachId} aria-label="Добавить существующее свойство" onChange={e => setAttachId(e.target.value)}><option value="">Добавить существующее свойство…</option>{free.map(p => <option key={p.id} value={p.id}>{p.name} · {PROP_LABEL[p.type]}</option>)}</select>
                  <button className="pillbtn" disabled={!attachId} onClick={() => { void run(() => propsRepo.attach(current.id, attachId)); setAttachId('') }}>Добавить</button>
                </div>
              )}
              <div className="line"><b>Новое свойство этого типа</b></div>
              <PropertyForm label="Создать" onSubmit={v => run(() => propsRepo.create(worldId, { ...v, scope: 'type', ownerTypeId: current.id }))} />
              <TemplatesSection worldId={worldId} type={current} types={cat.types} templates={cat.templates} archTemplates={cat.archTemplates} run={run} />
            </>}
          </div>
        </div>
      )}

      {tab === 'props' && (
        <div className="pane">
          <div className="line"><b>Новое глобальное свойство</b></div>
          <PropertyForm label="Создать" onSubmit={v => run(() => propsRepo.create(worldId, { ...v, scope: 'global' }))} />
          <div className="line"><b>Все свойства</b></div>
          {cat.props.length === 0 && <p className="muted">Свойств нет.</p>}
          {cat.props.map(p => (
            <div key={p.id} className="trow"><span className="name">{p.name} <span className="muted">· {PROP_LABEL[p.type]} · {ownerName(p)}</span></span>
              <button className="more shown" aria-label="В архив" onClick={() => void askArchiveProp(p)}>В архив</button></div>
          ))}
          {cat.archProps.length > 0 && <>
            <div className="line"><b className="muted">Архив свойств</b></div>
            {cat.archProps.map(p => (
              <div key={p.id} className="trow"><span className="name muted">{p.name}</span>
                <button className="more shown" aria-label="Восстановить" onClick={() => void run(() => propsRepo.restore(p.id))}>↩</button>
                <button className="more shown" aria-label="Удалить навсегда" onClick={() => { if (window.confirm(`Удалить свойство «${p.name}» навсегда? Значения во всех карточках будут удалены.`)) void run(() => propsRepo.deletePermanently(p.id)) }}>✕</button>
              </div>
            ))}
          </>}
        </div>
      )}

      {del && (
        <Modal title={`Удалить тип «${del.type.name}»`} onClose={() => setDel(null)}>
          <div className="form">
            <p>Карточек этого типа: <b>{del.cards}</b>. Подтипов: <b>{del.subtypes}</b> (поднимутся на уровень выше). Локальных свойств: <b>{del.localProps}</b>. Сами карточки не удаляются.</p>
            <label className="muted">Куда перенести карточки
              <select className="field" value={moveTo} onChange={e => setMoveTo(e.target.value)}>
                <option value="">Оставить без типа</option>
                {cat.types.filter(t => t.id !== del.type.id).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <button className="go" onClick={() => { const id = del.type.id, to = moveTo || null; setDel(null); if (sel === id) setSel(null); void run(() => typesRepo.archive(id, { moveCardsTo: to })) }}>Переместить в архив</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

export function TypesManager({ worldId, onClose }: { worldId: Id; onClose: () => void }) {
  return <Modal title="Типы и свойства" onClose={onClose} wide><TypesPanel worldId={worldId} /></Modal>
}

function PropOverride({ def, overrides, onSave }: { def: PropertyDef; overrides: Record<string, unknown>; onSave: (o: Record<string, unknown>) => void }) {
  const eff = { ...def.config, ...overrides }
  const [options, setOptions] = useState(((eff.options as string[] | undefined) ?? []).join(', '))
  const [min, setMin] = useState(typeof eff.min === 'number' ? String(eff.min) : ''), [max, setMax] = useState(typeof eff.max === 'number' ? String(eff.max) : '')
  const [range, setRange] = useState(!!eff.range), [error, setError] = useState('')
  const num = (v: string): number | null => v.trim() !== '' && !isNaN(+v) ? +v : null
  const save = () => {
    const o: Record<string, unknown> = {}
    if (def.type === 'select' || def.type === 'multiselect') {
      const list = options.split(',').map(x => x.trim()).filter(Boolean)
      if (list.length === 0) { setError('Нужен хотя бы один вариант'); return }
      if (JSON.stringify(list) !== JSON.stringify(def.config.options ?? [])) o.options = list
    }
    if (def.type === 'number') {
      const lo = num(min), hi = num(max)
      if (lo !== null && hi !== null && lo > hi) { setError('Минимум больше максимума'); return }
      if (lo !== (typeof def.config.min === 'number' ? def.config.min : null)) o.min = lo
      if (hi !== (typeof def.config.max === 'number' ? def.config.max : null)) o.max = hi
    }
    if (def.type === 'date' && range !== !!def.config.range) o.range = range
    onSave(o)
  }
  return (
    <div className="cfgbox" role="group" aria-label={'Настройки свойства ' + def.name}>
      {(def.type === 'select' || def.type === 'multiselect') && <input className="field" aria-label="Варианты через запятую" placeholder="Варианты через запятую" value={options} onChange={e => setOptions(e.target.value)} />}
      {def.type === 'number' && <div className="line"><input className="field" type="number" aria-label="Минимум" placeholder="Минимум" value={min} onChange={e => setMin(e.target.value)} /><input className="field" type="number" aria-label="Максимум" placeholder="Максимум" value={max} onChange={e => setMax(e.target.value)} /></div>}
      {def.type === 'date' && <label className="check"><input type="checkbox" checked={range} onChange={e => setRange(e.target.checked)} />Период</label>}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="line"><button type="button" className="pillbtn" onClick={save}>Сохранить</button><button type="button" className="ghost" onClick={() => onSave({})}>Сбросить до унаследованного</button></div>
      <p className="muted small">Настройка действует только для этого типа и его подтипов. Тип значения не меняется.</p>
    </div>
  )
}

const toFDate = (cal: Calendar, y: string, m: string, d: string): FDate | undefined => {
  if (!y.trim() || isNaN(+y)) return undefined
  const month = m.trim() && !isNaN(+m) ? +m : undefined
  const day = month && d.trim() && !isNaN(+d) ? +d : undefined
  return { calendarId: cal.id, year: +y, month, day, precision: day ? 'day' : month ? 'month' : 'year' }
}
function DatePart({ date, onChange, label }: { date?: FDate; onChange: (d: { y: string; m: string; d: string }) => void; label: string }) {
  const [y, setY] = useState(date ? String(date.year) : ''), [m, setM] = useState(date?.month ? String(date.month) : ''), [d, setD] = useState(date?.day ? String(date.day) : '')
  const emit = (ny: string, nm: string, nd: string) => onChange({ y: ny, m: nm, d: nd })
  return (
    <span className="dpart"><span className="muted">{label}</span>
      <input className="field num" inputMode="numeric" placeholder="Год" aria-label={label + ': год'} value={y} onChange={e => { setY(e.target.value); emit(e.target.value, m, d) }} />
      <input className="field num" inputMode="numeric" placeholder="Мес." aria-label={label + ': месяц'} value={m} onChange={e => { setM(e.target.value); emit(y, e.target.value, d) }} />
      <input className="field num" inputMode="numeric" placeholder="День" aria-label={label + ': день'} value={d} onChange={e => { setD(e.target.value); emit(y, m, e.target.value) }} />
    </span>
  )
}
function DateEditor({ cal, range, value, set }: { cal: Calendar; range: boolean; value: unknown; set: (v: DateValue | undefined) => void }) {
  const dv = isDateValue(value) ? value : undefined
  const [start, setStart] = useState<FDate | undefined>(dv?.date), [end, setEnd] = useState<FDate | undefined>(dv?.endDate), [err, setErr] = useState('')
  const apply = (s?: FDate, e?: FDate) => {
    setErr('')
    if (!s) return set(undefined)
    try { set(makeDateValue(cal, s, range ? e : undefined)) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <span className="dates">
      <DatePart date={dv?.date} label={range ? 'С' : 'Дата'} onChange={v => { const s = toFDate(cal, v.y, v.m, v.d); setStart(s); apply(s, end) }} />
      {range && <DatePart date={dv?.endDate} label="По" onChange={v => { const e = toFDate(cal, v.y, v.m, v.d); setEnd(e); apply(start, e) }} />}
      {err && <span className="err">{err}</span>}
    </span>
  )
}

export function PropertyBlock({ worldId, itemId }: { worldId: Id; itemId: Id }) {
  const cat = useCatalog(worldId)
  const [item, setItem] = useState<Item | null>(null), [cal, setCal] = useState<Calendar | null>(null), [cards, setCards] = useState<Item[]>([])
  useEffect(() => {
    void (async () => {
      setItem((await db.items.get(itemId)) ?? null)
      const w = await db.worlds.get(worldId)
      setCal((w && (await db.calendars.get(w.mainCalendarId))) || null)
      setCards(await db.items.where('worldId').equals(worldId).filter(i => !i.archivedAt && i.kind === 'card' && i.id !== itemId).toArray())
    })()
  }, [itemId, worldId])
  if (!item) return null
  const resolved = item.typeId ? resolveTypeProps(item.typeId, cat.types, cat.props, cat.typeProps) : []
  const hidden = Object.keys(splitProps(item.props, resolved).hidden).length
  const save = async (patch: Partial<Item>) => { await itemsRepo.update(item.id, patch); setItem({ ...item, ...patch }) }
  const setVal = (id: Id, v: unknown) => {
    const props = { ...item.props }
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) delete props[id]; else props[id] = v
    void save({ props })
  }
  const editor = (def: PropertyDef, config: Record<string, unknown>) => {
    const v = item.props[def.id]
    const options = (config.options as string[] | undefined) ?? []
    switch (def.type) {
      case 'text': return <input className="field" aria-label={def.name} value={(v as string) ?? ''} onChange={e => setVal(def.id, e.target.value)} />
      case 'longtext': return <textarea className="field" aria-label={def.name} rows={3} value={(v as string) ?? ''} onChange={e => setVal(def.id, e.target.value)} />
      case 'number': return <input className="field" type="number" aria-label={def.name} min={typeof config.min === 'number' ? config.min : undefined} max={typeof config.max === 'number' ? config.max : undefined} value={(v as number) ?? ''} onChange={e => setVal(def.id, e.target.value === '' ? undefined : +e.target.value)} />
      case 'url': return <input className="field" type="url" aria-label={def.name} placeholder="https://" value={(v as string) ?? ''} onChange={e => setVal(def.id, e.target.value)} />
      case 'color': return <input type="color" aria-label={def.name} value={(v as string) ?? '#888888'} onChange={e => setVal(def.id, e.target.value)} />
      case 'bool': return <input type="checkbox" aria-label={def.name} checked={!!v} onChange={e => setVal(def.id, e.target.checked || undefined)} />
      case 'select': return <select className="field" aria-label={def.name} value={(v as string) ?? ''} onChange={e => setVal(def.id, e.target.value)}><option value="">—</option>{options.map(o => <option key={o}>{o}</option>)}</select>
      case 'multiselect': return <span className="line wrap">{options.map(o => { const cur = (v as string[]) ?? []; return <button key={o} type="button" className={'chip' + (cur.includes(o) ? ' on' : '')} onClick={() => setVal(def.id, cur.includes(o) ? cur.filter(x => x !== o) : [...cur, o])}>{o}</button> })}</span>
      case 'link': return <select className="field" aria-label={def.name} value={(v as string) ?? ''} onChange={e => setVal(def.id, e.target.value)}><option value="">—</option>{cards.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
      case 'links': return <span className="line wrap">{cards.length === 0 && <span className="muted">Других карточек пока нет.</span>}{cards.map(c => { const cur = (v as string[]) ?? []; return <button key={c.id} type="button" className={'chip' + (cur.includes(c.id) ? ' on' : '')} onClick={() => setVal(def.id, cur.includes(c.id) ? cur.filter(x => x !== c.id) : [...cur, c.id])}>{c.title}</button> })}</span>
      case 'date': return cal ? <DateEditor key={def.id} cal={cal} range={!!config.range} value={v} set={nv => setVal(def.id, nv)} /> : null
      default: return <span className="muted">Этот тип значения пока не поддерживается.</span>
    }
  }
  return (
    <section className="pblock" aria-label="Свойства карточки">
      {resolved.length === 0 && <p className="muted">{item.typeId ? 'У этого типа нет свойств. Добавьте их в «Типы».' : 'Выберите тип, чтобы появились свойства.'}</p>}
      {resolved.map(r => <div key={r.def.id} className="prow"><label className="plabel">{r.def.name}</label><div className="pval">{editor(r.def, r.config)}</div></div>)}
      {hidden > 0 && <p className="muted small">Скрытых значений от других типов: {hidden}. Они вернутся, если вернуть прежний тип.</p>}
    </section>
  )
}

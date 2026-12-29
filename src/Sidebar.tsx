import { useEffect, useMemo, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { CardType, Id, Item, ItemKind } from './data/model'
import { itemsRepo } from './data/repos'
import { typesRepo } from './data/types.repo'
import { bulkRepo } from './data/bulk.repo'
import type { BulkResult } from './data/bulk.repo'
import { EMPTY_FILTER, KIND_LABEL, KIND_ORDER, SORT_LABEL, SORT_ORDER, activeFilterCount, buildRows, isFiltering, moveTargets, rangeBetween } from './docTree'
import type { DocFilter, SortMode } from './docTree'

const GLYPH: Record<ItemKind, string> = { folder: '▸', card: '◆', document: '¶', map: '◍', canvas: '▦', timeline: '≡', tree: '⑂' }

interface Props {
  worldId: Id
  docs: Item[]
  archived: Item[]
  active: Id | null
  closed: boolean
  onActive: (id: Id | null) => void
  onReload: () => Promise<void>
  onAdd: (kind: ItemKind) => void
}

export function Sidebar({ worldId, docs, archived, active, closed, onActive, onReload, onAdd }: Props) {
  const [filter, setFilter] = useState<DocFilter>(EMPTY_FILTER)
  const [sort, setSort] = useState<SortMode>('manual')
  const [foldersFirst, setFoldersFirst] = useState(true)
  const [open, setOpen] = useState<Record<Id, boolean>>({})
  const [menu, setMenu] = useState<Id | null>(null)
  const [renaming, setRenaming] = useState<Id | null>(null)
  const [dragId, setDragId] = useState<Id | null>(null)
  const [dropId, setDropId] = useState<Id | null>(null)
  const [selected, setSelected] = useState<Set<Id>>(new Set())
  const [anchor, setAnchor] = useState<Id | null>(null)
  const [showArchive, setShowArchive] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [types, setTypes] = useState<CardType[]>([])

  useEffect(() => { void typesRepo.listActive(worldId).then(setTypes) }, [worldId, filterOpen])
  useEffect(() => {
    const present = new Set([...docs, ...archived].map(d => d.id))
    setSelected(prev => prev.size && [...prev].some(id => !present.has(id)) ? new Set([...prev].filter(id => present.has(id))) : prev)
  }, [docs, archived])

  const rows = useMemo(() => buildRows(docs, open, filter, sort, foldersFirst, types), [docs, open, filter, sort, foldersFirst, types])
  const archiveRows = useMemo(() => [...archived].sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0)), [archived])
  const shown = showArchive ? archiveRows : rows.map(r => r.item)
  const order = shown.map(d => d.id)
  const filtering = isFiltering(filter)
  const badge = activeFilterCount(filter)
  const targets = useMemo(() => moveTargets(docs, selected), [docs, selected])

  const clearSelection = () => { setSelected(new Set()); setMoveOpen(false) }
  const toggle = (id: Id, range: boolean) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (range && anchor && order.includes(anchor)) for (const x of rangeBetween(order, anchor, id)) next.add(x)
      else if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setAnchor(id)
  }
  const finish = async (result: BulkResult, ids: Id[]) => {
    clearSelection()
    if (active && ids.includes(active)) onActive(null)
    await onReload()
    setMessage(result.failed.length ? `Не выполнено: ${result.failed.length} из ${ids.length}. ${result.failed[0].message}` : '')
  }
  const bulk = async (fn: (ids: Id[]) => Promise<BulkResult>, checkActive = false) => {
    const ids = [...selected]
    const result = await fn(ids)
    if (checkActive) await finish(result, ids)
    else { clearSelection(); await onReload(); setMessage(result.failed.length ? `Не выполнено: ${result.failed.length} из ${ids.length}. ${result.failed[0].message}` : '') }
  }
  const moveTo = async (ids: Id[], parentId: Id | null) => {
    setDragId(null); setDropId(null)
    const result = await bulkRepo.move(ids, parentId)
    if (parentId) setOpen(o => ({ ...o, [parentId]: true }))
    clearSelection()
    await onReload()
    setMessage(result.failed.length ? `Не перемещено: ${result.failed.length} из ${ids.length}. ${result.failed[0].message}` : '')
  }
  const dragIds = (id: Id) => selected.has(id) && selected.size > 1 ? [...selected] : [id]

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { clearSelection(); setFilterOpen(false); return }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !(e.target instanceof HTMLInputElement && e.target.type === 'text') && !(e.target instanceof HTMLInputElement && e.target.role === 'searchbox')) {
      e.preventDefault(); setSelected(new Set(order))
    }
  }
  const setKinds = (kind: ItemKind) => setFilter(f => ({ ...f, kinds: f.kinds.includes(kind) ? f.kinds.filter(k => k !== kind) : [...f.kinds, kind] }))

  return (
    <aside className={'sidebar glass' + (closed ? ' closed' : '')} onKeyDown={onKey}>
      <div className="sb-head">
        <input className="search" role="searchbox" placeholder="Поиск документов…" aria-label="Поиск документов" value={filter.query} onChange={e => setFilter(f => ({ ...f, query: e.target.value }))} />
        <button className={'sq' + (badge || sort !== 'manual' ? ' marked' : '')} aria-label="Фильтровать и сортировать" aria-expanded={filterOpen} onClick={() => setFilterOpen(o => !o)}>⇅{badge > 0 && <i className="dotbadge">{badge}</i>}</button>
        <button className="sq" aria-label="Новая папка" onClick={() => onAdd('folder')}>＋</button>
      </div>

      {filterOpen && (
        <div className="fpop glass" role="dialog" aria-label="Фильтр и сортировка">
          <b className="small muted">Сортировка</b>
          <div className="line wrap">{SORT_ORDER.map(m => <button key={m} className={'chip' + (sort === m ? ' on' : '')} aria-pressed={sort === m} onClick={() => setSort(m)}>{SORT_LABEL[m]}</button>)}</div>
          <label className="check"><input type="checkbox" checked={foldersFirst} onChange={e => setFoldersFirst(e.target.checked)} />Папки сверху</label>
          <b className="small muted">Показывать</b>
          <div className="line wrap">{KIND_ORDER.map(k => <button key={k} className={'chip' + (filter.kinds.includes(k) ? ' on' : '')} aria-pressed={filter.kinds.includes(k)} onClick={() => setKinds(k)}>{KIND_LABEL[k]}</button>)}</div>
          <b className="small muted">Тип карточек</b>
          <select className="field" aria-label="Тип карточек" value={filter.typeId ?? ''} onChange={e => setFilter(f => ({ ...f, typeId: e.target.value || null }))}>
            <option value="">Любой</option>
            {types.map(t => <option key={t.id} value={t.id}>{t.parentId ? '— ' : ''}{t.name}</option>)}
          </select>
          {(badge > 0 || sort !== 'manual' || !foldersFirst) && <button className="ghost" onClick={() => { setFilter(f => ({ ...EMPTY_FILTER, query: f.query })); setSort('manual'); setFoldersFirst(true) }}>Сбросить</button>}
        </div>
      )}

      {selected.size > 0 && (
        <div className="bulkbar" role="toolbar" aria-label="Действия с выбранным">
          <span className="count">Выбрано: {selected.size}</span>
          <button className="more shown" aria-label="Снять выбор" onClick={clearSelection}>✕</button>
          <button className="ghost" onClick={() => setSelected(new Set(order))}>Все</button>
          {showArchive ? (
            <>
              <button className="ghost" onClick={() => void bulk(bulkRepo.restore)}>Восстановить</button>
              <button className="ghost danger" onClick={() => { if (window.confirm(`Удалить навсегда: ${selected.size}? Это нельзя отменить.`)) void bulk(bulkRepo.deletePermanently) }}>Удалить навсегда</button>
            </>
          ) : (
            <>
              <button className="ghost" aria-expanded={moveOpen} onClick={() => setMoveOpen(o => !o)}>Переместить…</button>
              <button className="ghost danger" onClick={() => void bulk(bulkRepo.archive, true)}>В архив</button>
            </>
          )}
        </div>
      )}
      {moveOpen && !showArchive && selected.size > 0 && (
        <div className="fpop glass" role="menu" aria-label="Куда переместить">
          <button role="menuitem" className="prow-btn" onClick={() => void moveTo([...selected], null)}>▣ Корень мира</button>
          {targets.map(t => <button key={t.id} role="menuitem" className="prow-btn" style={{ paddingLeft: 8 + t.depth * 14 }} onClick={() => void moveTo([...selected], t.id)}>▸ {t.title}</button>)}
        </div>
      )}
      {message && <p className="sb-msg" role="status">{message}</p>}

      {showArchive ? (
        <ul className="list">
          {archiveRows.length === 0 && <li className="muted empty">Архив пуст.</li>}
          {archiveRows.map(d => (
            <li key={d.id} className={'row' + (selected.has(d.id) ? ' sel' : '')}>
              <input type="checkbox" className="check" aria-label={'Выбрать: ' + d.title} checked={selected.has(d.id)} onChange={() => {}} onClick={e => toggle(d.id, e.shiftKey)} />
              <span className="thumb">{GLYPH[d.kind]}</span><span className="name">{d.title}</span>
              <button className="more shown" aria-label={'Восстановить: ' + d.title} onClick={async () => { await itemsRepo.restore(d.id); await onReload() }}>↩</button>
              <button className="more shown" aria-label={'Удалить навсегда: ' + d.title} onClick={async () => { if (window.confirm('Удалить «' + d.title + '» навсегда?')) { await itemsRepo.deletePermanently(d.id); await onReload() } }}>✕</button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className={'list' + (selected.size > 0 ? ' selecting' : '')} onDragOver={e => dragId && e.preventDefault()} onDrop={e => { if (dragId) { e.preventDefault(); void moveTo(dragIds(dragId), null) } }}>
          {docs.length === 0 && <li className="muted empty">Документов пока нет.</li>}
          {docs.length > 0 && rows.length === 0 && <li className="muted empty">Ничего не найдено.</li>}
          {rows.map(({ item: d, depth }) => {
            const isFolder = d.kind === 'folder'
            return (
              <li key={d.id} style={{ position: 'relative' }}>
                <div className={'row' + (active === d.id ? ' active' : '') + (dropId === d.id ? ' drop' : '') + (selected.has(d.id) ? ' sel' : '')} style={{ paddingLeft: 6 + depth * 14 }}
                  draggable onDragStart={() => setDragId(d.id)} onDragEnd={() => { setDragId(null); setDropId(null) }}
                  onDragOver={e => { if (isFolder && dragId && dragId !== d.id) { e.preventDefault(); setDropId(d.id) } }}
                  onDrop={e => { if (isFolder && dragId) { e.preventDefault(); e.stopPropagation(); void moveTo(dragIds(dragId), d.id) } }}>
                  <input type="checkbox" className="check" aria-label={'Выбрать: ' + d.title} checked={selected.has(d.id)} onChange={() => {}} onClick={e => toggle(d.id, e.shiftKey)} />
                  <button className="thumb" aria-label={isFolder ? 'Развернуть' : 'Тип'} onClick={() => isFolder && !filtering && setOpen(o => ({ ...o, [d.id]: !o[d.id] }))}>
                    {isFolder && open[d.id] && !filtering ? '▾' : GLYPH[d.kind]}
                  </button>
                  {renaming === d.id
                    ? <input className="search" autoFocus defaultValue={d.title} onBlur={async e => { await itemsRepo.update(d.id, { title: e.target.value.trim() || d.title }); setRenaming(null); await onReload() }} onKeyDown={e => (e.key === 'Enter' || e.key === 'Escape') && (e.target as HTMLInputElement).blur()} />
                    : <button className="name" onClick={() => onActive(d.id)}>{d.title}</button>}
                  <button className="more" aria-label="Больше действий" onClick={() => setMenu(menu === d.id ? null : d.id)}>⋯</button>
                </div>
                {menu === d.id && (
                  <div className="menu glass" onMouseLeave={() => setMenu(null)}>
                    <button onClick={() => { setMenu(null); setRenaming(d.id) }}>Переименовать</button>
                    <button onClick={async () => { setMenu(null); await itemsRepo.archive(d.id); if (active === d.id) onActive(null); await onReload() }}>В архив</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <button className="arch" onClick={() => { setShowArchive(a => !a); clearSelection(); setMessage('') }}>{showArchive ? '← К документам' : 'Архив · ' + archived.length}</button>
      <div className="sb-foot">
        <button className="pill primary" onClick={() => onAdd('card')}>Карточка</button>
        <button className="pill" onClick={() => onAdd('map')}>Карта</button>
        <button className="pill" onClick={() => onAdd('canvas')}>Холст</button>
        <button className="pill" aria-label="Больше" onClick={() => onAdd('timeline')}>⋯</button>
      </div>
    </aside>
  )
}

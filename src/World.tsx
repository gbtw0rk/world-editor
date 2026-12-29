import { useEffect, useState } from 'react'
import type { WorldInfo } from './types'
import type { Item, ItemKind } from './data/model'
import { itemsRepo } from './data/repos'
import { seedStandardTypes } from './data/seed'
import { NewCardDialog } from './CardUI'
import { InfoPanel } from './InfoPanel'
import { CardWindow } from './CardWindow'

type Kind = ItemKind
const GLYPH: Record<Kind, string> = { folder: '▸', card: '◆', document: '¶', map: '◍', canvas: '▦', timeline: '≡', tree: '⑂' }
const TITLE: Record<Exclude<Kind, 'folder'>, string> = { card: 'Новая карточка', document: 'Новый документ', map: 'Новая карта', canvas: 'Новый холст', timeline: 'Новая хронология', tree: 'Новое дерево отношений' }

const TASKS: [string, string, Kind | null][] = [
  ['◆', 'Создайте свои первые 3 места или фракции', 'card'],
  ['◍', 'Набросайте свою первую карту', 'map'],
  ['▣', 'Загрузите своё первое изображение', null],
  ['◈', 'Установите изображение для вашего мира', null],
]

export function World({ world, onExit, onWorldChanged, onOpenWorld }: { world: WorldInfo; onExit: () => void; onWorldChanged: () => void; onOpenWorld: (id: string) => void }) {
  const [docs, setDocs] = useState<Item[]>([])
  const [archived, setArchived] = useState<Item[]>([])
  const [showArchive, setShowArchive] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [active, setActive] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sidebar, setSidebar] = useState(true)
  const [tab, setTab] = useState<'world' | 'quill' | 'wiki'>('world')
  const [menu, setMenu] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropId, setDropId] = useState<string | null>(null)
  const [newCard, setNewCard] = useState(false)
  const [info, setInfo] = useState(false)
  const [rev, setRev] = useState(0)

  const reload = async () => { setDocs(await itemsRepo.listActive(world.id)); setArchived(await itemsRepo.listArchive(world.id)) }
  useEffect(() => { void reload() }, [world.id])
  useEffect(() => { void seedStandardTypes(world.id) }, [world.id])

  const add = async (kind: Kind) => {
    if (kind === 'card') { setNewCard(true); return }
    const it = await itemsRepo.create(world.id, kind, kind === 'folder' ? 'Новая папка' : TITLE[kind])
    await reload(); setActive(it.id)
  }
  const move = async (id: string, parentId: string | null) => {
    setDragId(null); setDropId(null)
    if (id === parentId) return
    try { await itemsRepo.move(id, parentId); if (parentId) setOpen(o => ({ ...o, [parentId]: true })) } catch {}
    await reload()
  }
  const q = query.trim().toLowerCase()
  const visible = q ? docs.filter(d => d.title.toLowerCase().includes(q)) : docs

  const renderLevel = (parent: string | null, depth: number): JSX.Element[] =>
    visible.filter(d => (q ? true : d.parentId === parent)).flatMap(d => {
      const isFolder = d.kind === 'folder'
      return [
        <li key={d.id} style={{ position: 'relative' }}>
          <div className={'row' + (active === d.id ? ' active' : '') + (dropId === d.id ? ' drop' : '')} style={{ paddingLeft: 6 + depth * 14 }}
            draggable onDragStart={() => setDragId(d.id)} onDragEnd={() => { setDragId(null); setDropId(null) }}
            onDragOver={e => { if (isFolder && dragId && dragId !== d.id) { e.preventDefault(); setDropId(d.id) } }}
            onDrop={e => { if (isFolder && dragId) { e.preventDefault(); e.stopPropagation(); void move(dragId, d.id) } }}>
            <button className="thumb" aria-label={isFolder ? 'Развернуть' : 'Тип'} onClick={() => isFolder && setOpen(o => ({ ...o, [d.id]: !o[d.id] }))}>
              {isFolder && open[d.id] ? '▾' : GLYPH[d.kind]}
            </button>
            {renaming === d.id
              ? <input className="search" autoFocus defaultValue={d.title} onBlur={async e => { await itemsRepo.update(d.id, { title: e.target.value.trim() || d.title }); setRenaming(null); await reload() }} onKeyDown={e => (e.key === 'Enter' || e.key === 'Escape') && (e.target as HTMLInputElement).blur()} />
              : <button className="name" onClick={() => setActive(d.id)}>{d.title}</button>}
            <button className="more" aria-label="Больше действий" onClick={() => setMenu(menu === d.id ? null : d.id)}>⋯</button>
          </div>
          {menu === d.id && (
            <div className="menu glass" onMouseLeave={() => setMenu(null)}>
              <button onClick={() => { setMenu(null); setRenaming(d.id) }}>Переименовать</button>
              <button onClick={async () => { setMenu(null); await itemsRepo.archive(d.id); if (active === d.id) setActive(null); await reload() }}>В архив</button>
            </div>
          )}
        </li>,
        ...(isFolder && open[d.id] && !q ? renderLevel(d.id, depth + 1) : []),
      ]
    })

  const current = docs.find(d => d.id === active)

  return (
    <div className="frame">
      <header className="topbar">
        <button className="tab icon" aria-label={sidebar ? 'Скрыть боковую панель' : 'Развернуть боковую панель'} onClick={() => setSidebar(s => !s)}>☰</button>
        <button className="world glass" aria-label="К списку миров" onClick={onExit}><span className="avatar">{world.name[0]}</span><b>{world.name}</b><span className="muted">⌄</span></button>
        <nav role="tablist" aria-label="Вкладки мира" style={{ display: 'flex', gap: 4 }}>
          {([['world', '◍', 'Мир'], ['quill', '✎', 'Quill'], ['wiki', 'W', 'Wiki']] as const).map(([k, g, label]) => (
            <button key={k} role="tab" title={label} aria-label={label} className="tab icon sq-tab" aria-selected={tab === k} onClick={() => setTab(k)}>{g}</button>
          ))}
          <button className="tab icon sq-tab dim" aria-label="Новая вкладка">+</button>
        </nav>
        <span className="spacer" />
        <button className="ctl" onClick={() => setInfo(true)}>Информация</button>
        <button className="ctl">Обратная связь</button>
      </header>

      <main className="body">
        <aside className={'sidebar glass' + (sidebar ? '' : ' closed')}>
          <div className="sb-head">
            <input className="search" role="searchbox" placeholder="Поиск документов…" value={query} onChange={e => setQuery(e.target.value)} />
            <button className="sq" aria-label="Фильтровать и сортировать">⇅</button>
            <button className="sq" aria-label="Новая папка" onClick={() => void add('folder')}>▢＋</button>
          </div>
          {showArchive ? (
            <ul className="list">
              {archived.length === 0 && <li className="muted" style={{ padding: '10px 8px', fontSize: '.8125rem' }}>Архив пуст.</li>}
              {archived.map(d => (
                <li key={d.id} className="row"><span className="thumb">{GLYPH[d.kind]}</span><span className="name">{d.title}</span>
                  <button className="more" style={{ opacity: 1 }} onClick={async () => { await itemsRepo.restore(d.id); await reload() }}>↩</button>
                  <button className="more" style={{ opacity: 1 }} aria-label="Удалить навсегда" onClick={async () => { if (window.confirm('Удалить «' + d.title + '» навсегда?')) { await itemsRepo.deletePermanently(d.id); await reload() } }}>✕</button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="list" onDragOver={e => dragId && e.preventDefault()} onDrop={e => { if (dragId) { e.preventDefault(); void move(dragId, null) } }}>
              {docs.length === 0 && <li className="muted" style={{ padding: '10px 8px', fontSize: '.8125rem' }}>Документов пока нет.</li>}
              {renderLevel(null, 0)}
            </ul>
          )}
          <button className="arch" onClick={() => setShowArchive(a => !a)}>{showArchive ? '← К документам' : 'Архив · ' + archived.length}</button>
          <div className="sb-foot">
            <button className="pill primary" onClick={() => void add('card')}>Карточка</button>
            <button className="pill" onClick={() => void add('map')}>Карта</button>
            <button className="pill" onClick={() => void add('canvas')}>Холст</button>
            <button className="pill" aria-label="Больше" onClick={() => void add('timeline')}>⋯</button>
          </div>
        </aside>

        <section className={'home dots' + (sidebar ? '' : ' full')} aria-label="Главная мира">
          {tab !== 'world' ? <p className="muted">Раздел «{tab === 'quill' ? 'Quill' : 'Wiki'}» ещё не реализован.</p> : current ? (
            current.kind === 'card'
              ? <CardWindow key={current.id + ':' + rev} worldId={world.id} itemId={current.id} onClose={() => setActive(null)} onChanged={() => void reload()} onOpen={setActive}
                  onArchive={async () => { await itemsRepo.archive(current.id); setActive(null); await reload() }} />
              : <><h1>{current.title}</h1><p className="muted">Редактор этого типа будет в отдельном модуле.</p></>
          ) : (
            <>
              <h1 className="welcome">Добро пожаловать<br />в мир: {world.name.toUpperCase()}</h1>
              <div className="journey glass">
                <div className="jhead">◉ Путь миростроителя</div>
                <div className="seg">{Array.from({ length: 9 }, (_, i) => <i key={i} className={i < Math.min(docs.length, 9) ? 'on' : ''} />)}</div>
                {TASKS.map(([g, label, kind]) => (
                  <button key={label} className="task" onClick={() => kind && void add(kind)}><span className="ticon">{g}</span><span className="tlabel">{label}</span><span className="muted">→</span></button>
                ))}
              </div>
            </>
          )}
        </section>
      </main>
      {newCard && <NewCardDialog worldId={world.id} onClose={() => setNewCard(false)} onCreated={async it => { setNewCard(false); await reload(); setActive(it.id) }} />}
      {info && <InfoPanel world={world} onClose={() => { setInfo(false); setRev(r => r + 1); void reload() }} onWorldChanged={onWorldChanged} onItemsChanged={() => void reload()} onOpenWorld={onOpenWorld} />}
    </div>
  )
}

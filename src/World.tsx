import { useMemo, useState } from 'react'
import type { WorldInfo } from './types'

// Элемент панели документов: карточки, инструменты и папки в одном дереве (наше решение по папкам).
type Kind = 'folder' | 'card' | 'map' | 'canvas' | 'timeline' | 'tree'
interface Doc { id: string; title: string; kind: Kind; parentId: string | null }

const GLYPH: Record<Kind, string> = { folder: '▸', card: '◆', map: '◍', canvas: '▦', timeline: '≡', tree: '⑂' }
const TITLE: Record<Exclude<Kind, 'folder'>, string> = { card: 'Новая карточка', map: 'Новая карта', canvas: 'Новый холст', timeline: 'Новая хронология', tree: 'Новое дерево отношений' }

const TASKS: [string, string, Kind | null][] = [
  ['◆', 'Создайте свои первые 3 места или фракции', 'card'],
  ['◍', 'Набросайте свою первую карту', 'map'],
  ['▣', 'Загрузите своё первое изображение', null],
  ['◈', 'Установите изображение для вашего мира', null],
]
let seq = 0
const uid = () => `d${++seq}`

export function World({ world, onExit }: { world: WorldInfo; onExit: () => void }) {
  const [docs, setDocs] = useState<Doc[]>([])
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [active, setActive] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sidebar, setSidebar] = useState(true)
  const [tab, setTab] = useState<'world' | 'quill' | 'wiki'>('world')

  const add = (kind: Kind) => {
    const d: Doc = { id: uid(), kind, parentId: null, title: kind === 'folder' ? 'Новая папка' : TITLE[kind] }
    setDocs(p => [...p, d]); setActive(d.id)
  }
    const q = query.trim().toLowerCase()
  const visible = useMemo(() => (q ? docs.filter(d => d.title.toLowerCase().includes(q)) : docs), [docs, q])

  const renderLevel = (parent: string | null, depth: number): JSX.Element[] =>
    visible.filter(d => (q ? true : d.parentId === parent)).flatMap(d => {
      const isFolder = d.kind === 'folder'
      return [
        <li key={d.id}>
          <div className={'row' + (active === d.id ? ' active' : '')} style={{ paddingLeft: 6 + depth * 14 }}>
            <button className="thumb" aria-label={isFolder ? 'Развернуть' : 'Тип'} onClick={() => isFolder && setOpen(o => ({ ...o, [d.id]: !o[d.id] }))}>
              {isFolder && open[d.id] ? '▾' : GLYPH[d.kind]}
            </button>
            <button className="name" onClick={() => setActive(d.id)}>{d.title}</button>
            <button className="more" aria-label="Больше действий">⋯</button>
          </div>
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
        <button className="ctl">Обратная связь</button>
      </header>

      <main className="body">
        <aside className={'sidebar glass' + (sidebar ? '' : ' closed')}>
          <div className="sb-head">
            <input className="search" role="searchbox" placeholder="Поиск документов…" value={query} onChange={e => setQuery(e.target.value)} />
            <button className="sq" aria-label="Фильтровать и сортировать">⇅</button>
            <button className="sq" aria-label="Новая папка" onClick={() => add('folder')}>▢＋</button>
          </div>
          <ul className="list">
            {docs.length === 0 && <li className="muted" style={{ padding: '10px 8px', fontSize: '.8125rem' }}>Документов пока нет.</li>}
            {renderLevel(null, 0)}
          </ul>
          <div className="sb-foot">
            <button className="pill primary" onClick={() => add('card')}>Карточка</button>
            <button className="pill" onClick={() => add('map')}>Карта</button>
            <button className="pill" onClick={() => add('canvas')}>Холст</button>
            <button className="pill" aria-label="Больше" onClick={() => add('timeline')}>⋯</button>
          </div>
        </aside>

        <section className={'home dots' + (sidebar ? '' : ' full')} aria-label="Главная мира">
          {tab !== 'world' ? <p className="muted">Раздел «{tab === 'quill' ? 'Quill' : 'Wiki'}» ещё не реализован.</p> : current ? (
            <><h1>{current.title}</h1><p className="muted">Редактор этого типа будет в отдельном модуле.</p></>
          ) : (
            <>
              <h1 className="welcome">Добро пожаловать<br />в мир: {world.name.toUpperCase()}</h1>
              <div className="journey glass">
                <div className="jhead">◉ Путь миростроителя</div>
                <div className="seg">{Array.from({ length: 9 }, (_, i) => <i key={i} className={i < Math.min(docs.length, 9) ? 'on' : ''} />)}</div>
                {TASKS.map(([g, label, kind]) => (
                  <button key={label} className="task" onClick={() => kind && add(kind)}><span className="ticon">{g}</span><span className="tlabel">{label}</span><span className="muted">→</span></button>
                ))}
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  )
}

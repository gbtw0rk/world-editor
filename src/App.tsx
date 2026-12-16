import { useMemo, useState } from 'react'

// Элемент панели документов: карточки, инструменты и папки в одном дереве (наше решение по папкам).
type Kind = 'folder' | 'card' | 'map' | 'canvas' | 'timeline' | 'tree'
interface Doc { id: string; title: string; kind: Kind; parentId: string | null }

const GLYPH: Record<Kind, string> = { folder: '▸', card: '◆', map: '◍', canvas: '▦', timeline: '≡', tree: '⑂' }
const TITLE: Record<Exclude<Kind, 'folder'>, string> = { card: 'Новая карточка', map: 'Новая карта', canvas: 'Новый холст', timeline: 'Новая хронология', tree: 'Новое дерево отношений' }

let seq = 0
const uid = () => `d${++seq}`

export function App() {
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
  const words = 0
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
        <div className="world glass" style={{ borderRadius: '.5rem' }}>◈ Новый мир</div>
        <nav role="tablist" aria-label="Вкладки мира" style={{ display: 'flex', gap: 4 }}>
          {([['world', 'Мир'], ['quill', 'Quill'], ['wiki', 'Wiki']] as const).map(([k, label]) => (
            <button key={k} role="tab" className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
          ))}
          <button className="tab icon" aria-label="Новая вкладка">+</button>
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

        <section className={'home glass' + (sidebar ? '' : ' full')} aria-label="Главная мира">
          {tab !== 'world' ? <p className="muted">Раздел «{tab === 'quill' ? 'Quill' : 'Wiki'}» ещё не реализован.</p> : current ? (
            <><h1>{current.title}</h1><p className="muted">Редактор этого типа будет в отдельном модуле.</p></>
          ) : (
            <>
              <h1>Новый мир</h1>
              <div className="stats">
                <div className="stat"><b>{words}</b><span className="muted">слов</span></div>
                <div className="stat"><b>{docs.filter(d => d.kind !== 'folder').length}</b><span className="muted">документов</span></div>
                <div className="stat"><b>0</b><span className="muted">связей</span></div>
              </div>
              <div className="path"><b>Путь миростроителя</b><p className="muted" style={{ margin: '4px 0 0' }}>Создайте карточку, карту или хронологию: кнопки внизу боковой панели.</p></div>
            </>
          )}
        </section>
      </main>
    </div>
  )
}

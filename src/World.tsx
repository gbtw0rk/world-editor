import { useEffect, useState } from 'react'
import type { WorldInfo } from './types'
import type { Item, ItemKind } from './data/model'
import { itemsRepo } from './data/repos'
import { seedStandardTypes } from './data/seed'
import { NewCardDialog } from './CardUI'
import { Sidebar } from './Sidebar'
import { TimelineView } from './TimelineView'
import { InfoPanel } from './InfoPanel'
import { CardWindow } from './CardWindow'

type Kind = ItemKind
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
  const [active, setActive] = useState<string | null>(null)
  const [sidebar, setSidebar] = useState(true)
  const [tab, setTab] = useState<'world' | 'quill' | 'wiki'>('world')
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
        <Sidebar worldId={world.id} docs={docs} archived={archived} active={active} closed={!sidebar} onActive={setActive} onReload={reload} onAdd={kind => void add(kind)} />

        <section className={'home dots' + (sidebar ? '' : ' full') + (tab === 'world' && current?.kind === 'timeline' ? ' fill' : '')} aria-label="Главная мира">
          {tab !== 'world' ? <p className="muted">Раздел «{tab === 'quill' ? 'Quill' : 'Wiki'}» ещё не реализован.</p> : current ? (
            current.kind === 'card'
              ? <CardWindow key={current.id + ':' + rev} worldId={world.id} itemId={current.id} onClose={() => setActive(null)} onChanged={() => void reload()} onOpen={setActive}
                  onArchive={async () => { await itemsRepo.archive(current.id); setActive(null); await reload() }} />
              : current.kind === 'timeline'
                ? <TimelineView key={current.id + ':' + rev} worldId={world.id} itemId={current.id} onOpenCard={setActive} onChanged={() => void reload()} />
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

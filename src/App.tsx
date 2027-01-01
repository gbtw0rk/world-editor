import { useEffect, useState } from 'react'
import { World } from './World'
import { Wizard } from './Wizard'
import type { WorldInfo } from './types'
import { worldsRepo } from './data/repos'
import { Modal } from './CardUI'
import { ImportWorld } from './InfoPanel'

export function App() {
  const [worlds, setWorlds] = useState<WorldInfo[]>([])
  const [screen, setScreen] = useState<'where' | 'wizard' | string>('where')
  const [importing, setImporting] = useState(false)
  const refresh = async () => setWorlds(await worldsRepo.list())
  const openWorld = async (id: string) => { await refresh(); setImporting(false); setScreen(id) }
  useEffect(() => { worldsRepo.list().then(setWorlds) }, [])
  const current = worlds.find(w => w.id === screen)

  return (
    <div className="app">
      <nav className="rail" aria-label="Разделы">
        <button className="rbtn logo" aria-label="Главная" onClick={() => setScreen('where')}>◐</button>
        <button className="rbtn" title="Миры" aria-label="Миры" onClick={() => setScreen('where')}>▤</button>
        <button className="rbtn" title="Студия" aria-label="Студия" disabled>⛶</button>
        <button className="rbtn" title="Обзор" aria-label="Обзор" disabled>⌕</button>
        <button className="rbtn" title="Кампании" aria-label="Кампании" disabled>◎</button>
        <span className="spacer" />
        <button className="rbtn" title="Новый мир" aria-label="Новый мир" onClick={() => setScreen('wizard')}>＋</button>
      </nav>
      {screen === 'wizard' ? <Wizard onCancel={() => setScreen('where')} onDone={async w => { await worldsRepo.create(w); setWorlds(await worldsRepo.list()); setScreen(w.id) }} />
        : current ? <World key={current.id} world={current} onExit={() => setScreen('where')} onWorldChanged={() => void refresh()} onOpenWorld={id => void openWorld(id)} />
        : (
          <div className="stage night">
            <div>
              <h2>Куда?</h2>
              <div className="worlds">
                {worlds.map(w => <button key={w.id} className="wcard glass" onClick={() => setScreen(w.id)}><span className="avatar lg">{w.name[0]}</span><b>{w.name}</b><span className="muted">{w.genre}</span></button>)}
              </div>
              <div className="nav">
                <button className="pillbtn" onClick={() => setScreen('wizard')}>Новый мир</button>
                <button className="pillbtn" onClick={() => setImporting(true)}>Импортировать мир</button>
                <button className="pillbtn" disabled>Новая кампания</button>
                <button className="pillbtn" disabled>Новый Quill</button>
              </div>
            </div>
          </div>
        )}
      {importing && <Modal title="Импорт мира" onClose={() => setImporting(false)}><ImportWorld onImported={() => void refresh()} onOpen={id => void openWorld(id)} /></Modal>}
    </div>
  )
}

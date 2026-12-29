import { useCallback, useEffect, useState } from 'react'
import { db } from './data/db'
import { itemsRepo, worldsRepo, exportWorld } from './data/repos'
import { mediaRepo } from './data/media.repo'
import type { Id, Item, Media } from './data/model'
import type { WorldInfo } from './types'
import { Modal, TypesPanel } from './CardUI'
import { downloadJson, formatSize, safeFileName } from './download'
import { THEME_LABEL, THEME_ORDER, applyTheme, loadTheme, saveTheme } from './theme'
import type { ThemeChoice } from './theme'

type Section = 'main' | 'types' | 'media' | 'export' | 'archive'
const SECTIONS: [Section, string][] = [['main', 'Основное'], ['types', 'Типы'], ['media', 'Медиа'], ['export', 'Экспорт'], ['archive', 'Архив']]
const GLYPH: Record<Item['kind'], string> = { folder: '▸', card: '◆', document: '¶', map: '◍', canvas: '▦', timeline: '≡', tree: '⑂' }

function Thumb({ media }: { media: Media }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (media.kind !== 'image') return
    const made = URL.createObjectURL(media.blob)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [media])
  return url ? <img className="mthumb" src={url} alt="" /> : <span className="mthumb">{media.kind === 'audio' ? '♪' : media.kind === 'video' ? '▶' : '▤'}</span>
}

function MainSection({ world, onWorldChanged }: { world: WorldInfo; onWorldChanged: () => void }) {
  const [counts, setCounts] = useState<{ docs: number; folders: number; files: number; bytes: number } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void (async () => {
      const [items, media] = await Promise.all([itemsRepo.listActive(world.id), mediaRepo.listActive(world.id)])
      setCounts({ docs: items.filter(i => i.kind !== 'folder').length, folders: items.filter(i => i.kind === 'folder').length, files: media.length, bytes: media.reduce((n, m) => n + m.size, 0) })
    })()
  }, [world.id])
  return (
    <div className="pane">
      <label className="muted">Название мира
        <input className="field" key={world.name} defaultValue={world.name} aria-label="Название мира"
          onBlur={e => { const v = e.target.value.trim(); if (v && v !== world.name) { setError(''); void worldsRepo.rename(world.id, v).then(onWorldChanged).catch(err => setError((err as Error).message)) } else e.target.value = world.name }} />
      </label>
      {error && <p className="err" role="alert">{error}</p>}
      <p className="muted">Жанр: {world.genre} · Настроение: {world.mood}</p>
      {counts && <p>Документов: <b>{counts.docs}</b> · Папок: <b>{counts.folders}</b> · Файлов: <b>{counts.files}</b> ({formatSize(counts.bytes)})</p>}
    </div>
  )
}

function MediaSection({ worldId, onChanged }: { worldId: Id; onChanged: () => void }) {
  const [list, setList] = useState<Media[]>([])
  const [usage, setUsage] = useState<Record<Id, number>>({})
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const items = await mediaRepo.listActive(worldId)
    setList(items)
    setUsage(Object.fromEntries(await Promise.all(items.map(async m => [m.id, await mediaRepo.usage(m.id)] as const))))
  }, [worldId])
  useEffect(() => { void load() }, [load])
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn() } catch (e) { setError((e as Error).message) } await load(); onChanged() }
  const total = list.reduce((n, m) => n + m.size, 0)
  return (
    <div className="pane">
      <div className="line"><b>Файлы мира</b><span className="muted">{list.length} · {formatSize(total)}</span><span className="spacer" />
        <label className="pillbtn filebtn">＋ Загрузить<input type="file" multiple hidden aria-label="Загрузить файлы" onChange={e => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void run(async () => { for (const f of files) await mediaRepo.add(worldId, f) }) }} /></label>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {list.length === 0 && <p className="muted">Файлов пока нет. Изображения карточек появятся здесь.</p>}
      {list.map(m => (
        <div key={m.id} className="mrow">
          <Thumb media={m} />
          <span className="name"><b>{m.name}</b><span className="muted"> · {formatSize(m.size)} · {usage[m.id] ? 'используется: ' + usage[m.id] : 'не используется'}</span></span>
          <button className="more shown" aria-label={'В архив: ' + m.name} onClick={() => void run(() => mediaRepo.archive(m.id))}>В архив</button>
        </div>
      ))}
    </div>
  )
}

function ThemeSection() {
  const [choice, setChoice] = useState<ThemeChoice>(() => loadTheme())
  const pick = (c: ThemeChoice) => { setChoice(c); saveTheme(c); applyTheme(c) }
  return (
    <div className="pane">
      <b>Тема оформления</b>
      <div className="line wrap" role="group" aria-label="Тема">
        {THEME_ORDER.map(c => <button key={c} className={'chip' + (choice === c ? ' on' : '')} aria-pressed={choice === c} onClick={() => pick(c)}>{THEME_LABEL[c]}</button>)}
      </div>
      <p className="muted small">«Как в системе» переключается вместе с темой устройства. Выбор запоминается в этом браузере.</p>
    </div>
  )
}

function ExportSection({ world }: { world: WorldInfo }) {
  const [busy, setBusy] = useState(false), [done, setDone] = useState(''), [error, setError] = useState('')
  const go = async () => {
    setBusy(true); setError(''); setDone('')
    try {
      const data = await exportWorld(world.id)
      const name = `${safeFileName(world.name)}-${new Date().toISOString().slice(0, 10)}.json`
      const size = downloadJson(name, data)
      setDone(`Сохранено: ${name} (${formatSize(size)})`)
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  return (
    <div className="pane">
      <b>Экспорт мира</b>
      <p className="muted">Файл JSON со всеми данными мира: документы, карточки, типы и свойства, шаблоны, отношения, календари, теги и версии. Сами файлы медиа в него не входят, остаются только их описания.</p>
      <label className="check"><input type="checkbox" disabled />С файлами медиа <span className="muted">(появится вместе с ZIP-архивами)</span></label>
      <label className="check"><input type="checkbox" disabled />Markdown по документам <span className="muted">(появится вместе с редактором текста)</span></label>
      <div className="line"><button className="go" disabled={busy} onClick={() => void go()}>Скачать JSON</button></div>
      {done && <p role="status">{done}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  )
}

function ArchiveSection({ worldId, onChanged }: { worldId: Id; onChanged: () => void }) {
  const [items, setItems] = useState<Item[]>([]), [files, setFiles] = useState<Media[]>([]), [error, setError] = useState('')
  const load = useCallback(async () => { setItems(await itemsRepo.listArchive(worldId)); setFiles(await mediaRepo.listArchive(worldId)) }, [worldId])
  useEffect(() => { void load() }, [load])
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn() } catch (e) { setError((e as Error).message) } await load(); onChanged() }
  return (
    <div className="pane">
      {error && <p className="err" role="alert">{error}</p>}
      <div className="line"><b>Документы</b></div>
      {items.length === 0 && <p className="muted">В архиве нет документов.</p>}
      {items.map(d => (
        <div key={d.id} className="trow"><span className="name"><span className="muted">{GLYPH[d.kind]}</span> {d.title}</span>
          <button className="more shown" aria-label={'Восстановить: ' + d.title} onClick={() => void run(() => itemsRepo.restore(d.id))}>↩</button>
          <button className="more shown" aria-label={'Удалить навсегда: ' + d.title} onClick={() => { if (window.confirm(`Удалить «${d.title}» навсегда?`)) void run(() => itemsRepo.deletePermanently(d.id)) }}>✕</button>
        </div>
      ))}
      <div className="line"><b>Файлы</b></div>
      {files.length === 0 && <p className="muted">В архиве нет файлов.</p>}
      {files.map(m => (
        <div key={m.id} className="mrow"><Thumb media={m} /><span className="name"><b>{m.name}</b><span className="muted"> · {formatSize(m.size)}</span></span>
          <button className="more shown" aria-label={'Восстановить файл: ' + m.name} onClick={() => void run(() => mediaRepo.restore(m.id))}>↩</button>
          <button className="more shown" aria-label={'Удалить файл навсегда: ' + m.name} onClick={() => { if (window.confirm(`Удалить файл «${m.name}» навсегда?`)) void run(() => mediaRepo.deletePermanently(m.id)) }}>✕</button>
        </div>
      ))}
      <p className="muted small">Архив типов, свойств и шаблонов находится в разделе «Типы».</p>
    </div>
  )
}

export function InfoPanel({ world, onClose, onWorldChanged, onItemsChanged }: { world: WorldInfo; onClose: () => void; onWorldChanged: () => void; onItemsChanged: () => void }) {
  const [section, setSection] = useState<Section>('main')
  return (
    <Modal title="Информация о мире" onClose={onClose} wide>
      <div className="info">
        <nav className="info-nav" aria-label="Разделы">
          {SECTIONS.map(([k, label]) => <button key={k} className={'tab' + (section === k ? ' on' : '')} aria-current={section === k ? 'page' : undefined} onClick={() => setSection(k)}>{label}</button>)}
        </nav>
        <div className="info-body">
          {section === 'main' && <MainSection world={world} onWorldChanged={onWorldChanged} />}
          {section === 'types' && <TypesPanel worldId={world.id} />}
          {section === 'media' && <MediaSection worldId={world.id} onChanged={onItemsChanged} />}
          {section === 'export' && <ExportSection world={world} />}
          {section === 'archive' && <ArchiveSection worldId={world.id} onChanged={onItemsChanged} />}
        </div>
      </div>
    </Modal>
  )
}

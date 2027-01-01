import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { db } from './data/db'
import { itemsRepo } from './data/repos'
import { mediaRepo } from './data/media.repo'
import { propsRepo } from './data/props.repo'
import { cardRepo, isToolBlock } from './data/card.repo'
import type { ToolBlockKind } from './data/card.repo'
import { coverPlacement, moveCrop, resizeCrop, fitCrop, RATIO_LABEL, RATIO_ORDER } from './data/crop'
import { resolveTypeProps, typeChain } from './data/resolve'
import type { CardBlock, CoverCrop, CoverRatio, Id, Item } from './data/model'
import { Modal, PropertyBlock, PropertyForm, useCatalog } from './CardUI'

const BANNER_ASPECT = 504 / 118
const PORTRAIT_ASPECT = 3 / 4
const FULL: CoverCrop = { ratio: 'free', x: 0, y: 0, w: 1, h: 1 }
const KIND_LABEL: Record<ToolBlockKind, string> = { map: 'Карта', canvas: 'Холст', timeline: 'Хронология', tree: 'Дерево отношений' }
const BLOCK_BUTTONS: { kind: 'text' | 'media' | ToolBlockKind | 'note'; label: string; glyph: string }[] = [
  { kind: 'text', label: 'Текст', glyph: '≡' },
  { kind: 'media', label: 'Медиа', glyph: '▣' },
  { kind: 'map', label: 'Карта', glyph: '◍' },
  { kind: 'canvas', label: 'Холст', glyph: '▦' },
  { kind: 'timeline', label: 'Хронология', glyph: '≡' },
  { kind: 'tree', label: 'Дерево отношений', glyph: '⑂' },
  { kind: 'note', label: 'Заметка', glyph: '▤' },
]
const LATER = new Set(['text', 'media'])

interface Size { w: number; h: number }

function CropDialog({ url, size, initial, onSave, onClose }: { url: string; size: Size; initial: CoverCrop; onSave: (c: CoverCrop) => void; onClose: () => void }) {
  const [crop, setCrop] = useState<CoverCrop>(initial)
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<{ mode: 'move' | 'size'; sx: number; sy: number; start: CoverCrop } | null>(null)
  const begin = (mode: 'move' | 'size') => (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault(); e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { mode, sx: e.clientX, sy: e.clientY, start: crop }
  }
  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current, box = stage.current?.getBoundingClientRect()
    if (!d || !box) return
    const dx = (e.clientX - d.sx) / box.width, dy = (e.clientY - d.sy) / box.height
    setCrop(d.mode === 'move' ? moveCrop(d.start, d.start.x + dx, d.start.y + dy) : resizeCrop(d.start, d.start.x + d.start.w + dx, d.start.y + d.start.h + dy, size.w, size.h))
  }
  const onKey = (e: React.KeyboardEvent) => {
    const step = 0.01
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const d = delta[e.key]
    if (!d) return
    e.preventDefault()
    setCrop(c => e.shiftKey ? resizeCrop(c, c.x + c.w + d[0], c.y + c.h + d[1], size.w, size.h) : moveCrop(c, c.x + d[0], c.y + d[1]))
  }
  const pick = (ratio: CoverRatio) => setCrop(fitCrop(ratio, size.w, size.h, { cx: crop.x + crop.w / 2, cy: crop.y + crop.h / 2 }))
  return (
    <Modal title="Обрезать изображение" onClose={onClose}>
      <div className="line wrap" role="group" aria-label="Соотношение сторон">
        {RATIO_ORDER.map(r => <button key={r} type="button" className={'chip' + (crop.ratio === r ? ' on' : '')} aria-pressed={crop.ratio === r} onClick={() => pick(r)}>{RATIO_LABEL[r]}</button>)}
      </div>
      <div className="crop-stage" ref={stage}>
        <img src={url} alt="" draggable={false} />
        <div className="crop-rect" tabIndex={0} role="group" aria-label="Область обрезки, стрелки двигают, Shift меняет размер"
          style={{ left: crop.x * 100 + '%', top: crop.y * 100 + '%', width: crop.w * 100 + '%', height: crop.h * 100 + '%' }}
          onPointerDown={begin('move')} onPointerMove={onMove} onPointerUp={() => { drag.current = null }} onKeyDown={onKey}>
          <span className="crop-h" onPointerDown={begin('size')} />
        </div>
      </div>
      <div className="line"><button type="button" className="ghost" onClick={onClose}>Отмена</button><span className="spacer" /><button type="button" className="go" onClick={() => onSave(crop)}>Сохранить</button></div>
    </Modal>
  )
}

function Aliases({ aliases, onChange }: { aliases: string[]; onChange: (a: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const commit = () => { if (draft.trim()) onChange([...aliases, draft]); setDraft('') }
  return (
    <div className="cw-aliases">
      <span className="muted">⌗ Псевдонимы</span>
      {aliases.map(a => <span key={a} className="alias">{a}<button type="button" aria-label={'Убрать псевдоним ' + a} onClick={() => onChange(aliases.filter(x => x !== a))}>✕</button></span>)}
      <input className="alias-in" placeholder="＋ Добавить" aria-label="Добавить псевдоним" value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit() } }} />
    </div>
  )
}

function LinkPicker({ worldId, kind, onPick, onCreate }: { worldId: Id; kind: ToolBlockKind; onPick: (id: Id) => void; onCreate: () => void }) {
  const [q, setQ] = useState(''), [list, setList] = useState<Item[]>([])
  useEffect(() => { void db.items.where('[worldId+kind]').equals([worldId, kind]).filter(i => !i.archivedAt).toArray().then(setList) }, [worldId, kind])
  const shown = list.filter(i => i.title.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="picker glass">
      <input className="field" autoFocus placeholder={'Поиск: ' + KIND_LABEL[kind]} aria-label={'Поиск: ' + KIND_LABEL[kind]} value={q} onChange={e => setQ(e.target.value)} />
      <button type="button" className="prow-btn" onClick={onCreate}>＋ Новая: {KIND_LABEL[kind]}</button>
      {shown.map(i => <button key={i.id} type="button" className="prow-btn" onClick={() => onPick(i.id)}>{i.title}</button>)}
      {shown.length === 0 && list.length > 0 && <span className="muted small">Ничего не найдено.</span>}
    </div>
  )
}

function BlockView({ worldId, cardId, block, linked, first, last, onChange, onOpen, onError }: {
  worldId: Id; cardId: Id; block: CardBlock; linked?: Item; first: boolean; last: boolean
  onChange: () => void; onOpen: (id: Id) => void; onError: (m: string) => void
}) {
  const [picking, setPicking] = useState(false)
  const run = async (fn: () => Promise<unknown>) => { try { await fn() } catch (e) { onError((e as Error).message) } onChange() }
  const tool = isToolBlock(block.kind) ? block.kind : null
  return (
    <section className="cw-block" aria-label={'Блок: ' + (block.title || block.kind)}>
      <div className="line">
        <input className="block-title" placeholder="Заголовок блока" aria-label="Заголовок блока" key={block.id + ':' + block.title} defaultValue={block.title}
          onBlur={e => { if (e.target.value !== block.title) void run(() => cardRepo.updateBlock(cardId, block.id, { title: e.target.value })) }} />
        <button className="more shown" aria-label="Поднять блок" disabled={first} onClick={() => void run(() => cardRepo.moveBlock(cardId, block.id, -1))}>↑</button>
        <button className="more shown" aria-label="Опустить блок" disabled={last} onClick={() => void run(() => cardRepo.moveBlock(cardId, block.id, 1))}>↓</button>
        <button className="more shown" aria-label="Удалить блок" onClick={() => void run(() => cardRepo.removeBlock(cardId, block.id))}>✕</button>
      </div>
      {block.kind === 'note' && (
        <textarea className="field note" rows={4} aria-label="Текст заметки" key={block.id + ':n'} defaultValue={block.text ?? ''} placeholder="Заметка"
          onBlur={e => { if (e.target.value !== (block.text ?? '')) void run(() => cardRepo.updateBlock(cardId, block.id, { text: e.target.value })) }} />
      )}
      {tool && (
        <div className="linkrow">
          {block.refId && linked && !linked.archivedAt && (
            <>
              <button type="button" className="linkcard" onClick={() => onOpen(linked.id)}><b>{linked.title}</b><span className="muted">Открыть</span></button>
              <button type="button" className="ghost" onClick={() => setPicking(p => !p)}>Сменить</button>
              <button type="button" className="ghost" onClick={() => void run(() => cardRepo.linkBlock(cardId, block.id, undefined))}>Отвязать</button>
            </>
          )}
          {block.refId && (!linked || linked.archivedAt) && (
            <>
              <span className="muted">{linked ? 'Элемент «' + linked.title + '» в архиве.' : 'Элемент удалён.'}</span>
              <button type="button" className="ghost" onClick={() => setPicking(p => !p)}>Выбрать другой</button>
            </>
          )}
          {!block.refId && <button type="button" className="pillbtn" onClick={() => setPicking(p => !p)}>Выбрать: {KIND_LABEL[tool]}</button>}
          {picking && (
            <LinkPicker worldId={worldId} kind={tool}
              onPick={id => { setPicking(false); void run(() => cardRepo.linkBlock(cardId, block.id, id)) }}
              onCreate={() => { setPicking(false); void run(() => cardRepo.createLinked(cardId, block.id)) }} />
          )}
        </div>
      )}
    </section>
  )
}

export function CardWindow({ worldId, itemId, onClose, onChanged, onOpen, onArchive }: {
  worldId: Id; itemId: Id; onClose: () => void; onChanged: () => void; onOpen: (id: Id) => void; onArchive: () => void
}) {
  const cat = useCatalog(worldId)
  const [item, setItem] = useState<Item | null>(null)
  const [blocks, setBlocks] = useState<CardBlock[]>([])
  const [linked, setLinked] = useState<Record<Id, Item | undefined>>({})
  const [url, setUrl] = useState<string | null>(null)
  const [size, setSize] = useState<Size | null>(null)
  const [tplOpen, setTplOpen] = useState(false), [cropping, setCropping] = useState(false), [menu, setMenu] = useState(false), [wide, setWide] = useState(false), [addProp, setAddProp] = useState(false)
  const [attachId, setAttachId] = useState<Id | ''>(''), [rev, setRev] = useState(0), [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    const it = (await db.items.get(itemId)) ?? null
    setItem(it)
    const layout = await cardRepo.getLayout(itemId)
    setBlocks(layout.blocks)
    const refs = layout.blocks.flatMap(b => b.refId ? [b.refId] : [])
    const found = await db.items.bulkGet(refs)
    setLinked(Object.fromEntries(refs.map((id, i) => [id, found[i]])))
  }, [itemId])
  useEffect(() => { void refresh() }, [refresh])

  const mediaId = item?.coverMediaId
  useEffect(() => {
    setSize(null)
    if (!mediaId) { setUrl(null); return }
    let made: string | null = null, alive = true
    void mediaRepo.get(mediaId).then(m => { if (alive && m) { made = URL.createObjectURL(m.blob); setUrl(made) } })
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
  }, [mediaId])

  const act = async (fn: () => Promise<unknown>) => {
    setError('')
    try { await fn() } catch (e) { setError((e as Error).message) }
    await refresh(); onChanged()
  }
  const changeBlocks = async () => { await refresh(); onChanged() }

  if (!item) return null
  const hidden = !!item.hiddenFromWiki
  const portrait = !!item.coverPortrait
  const crop = item.coverCrop ?? FULL
  const type = cat.types.find(t => t.id === item.typeId)
  const resolved = item.typeId ? resolveTypeProps(item.typeId, cat.types, cat.props, cat.typeProps) : []
  const chainIds = item.typeId ? typeChain(item.typeId, cat.types).map(t => t.id).reverse() : []
  const offered = chainIds.flatMap(id => cat.templates.filter(t => t.typeId === id))
  const freeProps = cat.props.filter(p => p.scope === 'global' && !resolved.some(r => r.def.id === p.id))

  const upload = async (f: File | undefined) => {
    if (!f) return
    await act(async () => {
      if (!f.type.startsWith('image/')) throw new Error('Выберите файл изображения')
      const m = await mediaRepo.add(worldId, f)
      await cardRepo.setCover(itemId, m.id, FULL)
    })
  }

  const cover = url ? (
    <div className={'cw-cover' + (portrait ? ' portrait' : '')}>
      <img src={url} alt="" draggable={false} onLoad={e => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        style={size ? (() => { const p = coverPlacement(crop, size.w, size.h, portrait ? PORTRAIT_ASPECT : BANNER_ASPECT); return { width: p.width + '%', height: p.height + '%', left: p.left + '%', top: p.top + '%' } })() : { opacity: 0 }} />
      <div className="cw-tools">
        <button type="button" onClick={() => void act(() => cardRepo.setPortrait(itemId, !portrait))}>{portrait ? 'Переключить в режим баннера' : 'Переключить в портретный режим'}</button>
        <button type="button" onClick={() => file.current?.click()}>Изменить медиа</button>
        <button type="button" disabled={!size} onClick={() => setCropping(true)}>Обрезать</button>
        <button type="button" onClick={() => void act(() => cardRepo.removeCover(itemId))}>Удалить изображение</button>
      </div>
    </div>
  ) : null

  const meta = (
    <div className="cw-meta">
      <div className="cw-titlerow">
        <input className="cw-title" key={item.id + ':t'} defaultValue={item.title} aria-label="Название карточки"
          onBlur={e => { const v = e.target.value.trim(); if (!v) { e.target.value = item.title; return } if (v !== item.title) void act(() => itemsRepo.update(itemId, { title: v })) }}
          onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        <select className="typechip" aria-label="Тип карточки" value={item.typeId ?? ''} onChange={e => void act(async () => { await itemsRepo.update(itemId, { typeId: e.target.value || undefined }); setRev(r => r + 1) })}>
          <option value="">Без типа</option>
          {cat.types.map(t => <option key={t.id} value={t.id}>{t.parentId ? (cat.types.find(p => p.id === t.parentId)?.name ?? '') + ' / ' : ''}{t.name}</option>)}
        </select>
        <button type="button" className="eye" aria-pressed={hidden} aria-label={hidden ? 'Показывать в вики' : 'Скрыть из вики'} title={hidden ? 'Скрыто из вики' : 'Показывается в вики'}
          onClick={() => void act(() => cardRepo.setHiddenFromWiki(itemId, !hidden))}>{hidden ? '◌' : '◉'}</button>
      </div>
      <Aliases aliases={item.aliases} onChange={a => void act(() => cardRepo.setAliases(itemId, a))} />
    </div>
  )

  return (
    <article className={'cardwin glass' + (wide ? ' max' : '')} aria-label={'Карточка: ' + item.title}>
      <div className="cw-top">
        <button className="sq" aria-label="Больше действий" onClick={() => setMenu(m => !m)}>⋯</button>
        <button className="sq" aria-label={wide ? 'Свернуть' : 'Развернуть'} onClick={() => setWide(w => !w)}>▫</button>
        <button className="sq" aria-label="Закрыть карточку" onClick={onClose}>✕</button>
        {menu && (
          <div className="menu glass cw-menu" onMouseLeave={() => setMenu(false)}>
            <button onClick={() => { setMenu(false); void act(() => cardRepo.setHiddenFromWiki(itemId, !hidden)) }}>{hidden ? 'Показывать в вики' : 'Скрыть из вики'}</button>
            <button onClick={() => { setMenu(false); file.current?.click() }}>{url ? 'Изменить изображение' : 'Добавить изображение'}</button>
            <button onClick={() => { setMenu(false); onArchive() }}>В архив</button>
          </div>
        )}
      </div>
      <input ref={file} type="file" accept="image/*" hidden aria-label="Выбрать изображение" onChange={e => { void upload(e.target.files?.[0]); e.target.value = '' }} />
      {error && <p className="err" role="alert">{error}</p>}

      {portrait && cover ? <div className="cw-portraitrow">{cover}{meta}</div> : <>{cover}{meta}</>}
      {!url && <button type="button" className="ghost cw-addcover" onClick={() => file.current?.click()}>＋ Добавить изображение</button>}

      <PropertyBlock key={item.id + ':' + (item.typeId ?? '') + ':' + rev} worldId={worldId} itemId={itemId} />
      <div className="addprop">
        <button type="button" className="ghost" disabled={!item.typeId} title={item.typeId ? undefined : 'Сначала выберите тип'} onClick={() => setAddProp(a => !a)}>＋ Добавить свойство</button>
        {addProp && type && (
          <div className="picker glass">
            <p className="muted small">Свойство добавится всему типу «{type.name}», а не только этой карточке.</p>
            {freeProps.length > 0 && (
              <div className="line">
                <select className="field" aria-label="Существующее свойство" value={attachId} onChange={e => setAttachId(e.target.value)}><option value="">Существующее свойство…</option>{freeProps.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <button type="button" className="pillbtn" disabled={!attachId} onClick={() => { void act(() => propsRepo.attach(type.id, attachId)).then(() => { setAttachId(''); setAddProp(false); setRev(r => r + 1); void cat.reload() }) }}>Добавить</button>
              </div>
            )}
            <PropertyForm label="Создать" onSubmit={async v => { await act(() => propsRepo.create(worldId, { ...v, scope: 'type', ownerTypeId: type.id })); setAddProp(false); setRev(r => r + 1); await cat.reload() }} />
          </div>
        )}
      </div>

      {blocks.map((b, i) => <BlockView key={b.id} worldId={worldId} cardId={itemId} block={b} linked={b.refId ? linked[b.refId] : undefined} first={i === 0} last={i === blocks.length - 1} onChange={() => void changeBlocks()} onOpen={onOpen} onError={setError} />)}

      <div className="cw-start">
        {blocks.length === 0 && <span className="muted small">Начните с</span>}
        <div className="line wrap">
          <button type="button" className="chip" aria-expanded={tplOpen} disabled={!item.typeId} title={item.typeId ? undefined : 'Сначала выберите тип'} onClick={() => setTplOpen(o => !o)}>▤ Шаблоны</button>
          {BLOCK_BUTTONS.map(b => (
            <button key={b.kind} type="button" className="chip" disabled={LATER.has(b.kind)} title={LATER.has(b.kind) ? 'Появится после подключения редактора текста и медиатеки' : undefined}
              onClick={() => void act(() => cardRepo.addBlock(itemId, b.kind))}>{b.glyph} {b.label}</button>
          ))}
        </div>
        {tplOpen && (
          <div className="picker glass">
            {offered.length === 0 && <span className="muted small">У этого типа нет шаблонов. Создайте их в «Типы».</span>}
            {offered.map(t => (
              <button key={t.id} type="button" className="prow-btn" onClick={() => { setTplOpen(false); void act(() => cardRepo.applyTemplate(itemId, t.id)) }}>
                {t.name}{t.isDefault ? ' · основной' : ''} <span className="muted">блоков: {t.layout.blocks.length}</span>
              </button>
            ))}
            {offered.length > 0 && <span className="muted small">Блоки добавятся в конец карточки.</span>}
          </div>
        )}
        <div className="line"><span className="muted small" title="Режимы шаблонов появятся вместе с шаблонами">Управляемые шаблоны</span><button type="button" className="chip" disabled>Свободный</button></div>
      </div>

      {cropping && url && size && <CropDialog url={url} size={size} initial={crop} onClose={() => setCropping(false)} onSave={c => { setCropping(false); void act(() => cardRepo.setCrop(itemId, c)) }} />}
    </article>
  )
}

import { useState } from 'react'
import { templatesRepo, pickDefaultTemplate } from './data/templates.repo'
import { ADDABLE_BLOCKS, BLOCK_LABEL } from './data/blocks'
import type { BlockKind, CardType, Id, Template, TemplateBlock } from './data/model'

interface Props {
  worldId: Id
  type: CardType
  types: CardType[]
  templates: Template[]
  archTemplates: Template[]
  run: (fn: () => Promise<unknown>) => Promise<void>
}

export function TemplatesSection({ worldId, type, types, templates, archTemplates, run }: Props) {
  const [sel, setSel] = useState<Id | null>(null)
  const own = templates.filter(t => t.typeId === type.id)
  const ownArchived = archTemplates.filter(t => t.typeId === type.id)
  const inherited = own.length === 0 ? pickDefaultTemplate(type.id, types, templates) : undefined
  const current = own.find(t => t.id === sel) ?? null
  const blocks = current?.layout.blocks ?? []
  const setBlocks = (next: TemplateBlock[]) => run(() => templatesRepo.update(current!.id, { layout: { blocks: next } }))
  const move = (i: number, delta: -1 | 1) => {
    const next = [...blocks]
    ;[next[i], next[i + delta]] = [next[i + delta], next[i]]
    void setBlocks(next)
  }
  return (
    <div className="tpl-section" aria-label="Шаблоны типа">
      <div className="line">
        <b>Шаблоны типа</b>
        <button type="button" className="ghost" onClick={() => { const n = window.prompt('Название шаблона'); if (n?.trim()) void run(async () => { const t = await templatesRepo.create(worldId, type.id, n.trim()); setSel(t.id) }) }}>＋ Шаблон</button>
      </div>
      {own.length === 0 && (
        <p className="muted small">
          {inherited ? `Своих шаблонов нет, действует «${inherited.name}» от «${types.find(t => t.id === inherited.typeId)?.name ?? ''}».` : 'Шаблонов нет: новые карточки этого типа создаются пустыми.'}
        </p>
      )}
      {own.map(t => (
        <div key={t.id} className={'trow' + (sel === t.id ? ' active' : '')}>
          <button type="button" className="name" onClick={() => setSel(sel === t.id ? null : t.id)}>{t.name}</button>
          {t.isDefault ? <span className="badge">основной</span> : <button type="button" className="more shown" onClick={() => void run(() => templatesRepo.setDefault(t.id))}>Сделать основным</button>}
          <button type="button" className="more shown" aria-label={'В архив: ' + t.name} onClick={() => { if (sel === t.id) setSel(null); void run(() => templatesRepo.archive(t.id)) }}>В архив</button>
        </div>
      ))}
      {current && (
        <div className="cfgbox">
          <input className="field" key={current.id + ':' + current.name} defaultValue={current.name} aria-label="Название шаблона"
            onBlur={e => { const v = e.target.value.trim(); if (v && v !== current.name) void run(() => templatesRepo.update(current.id, { name: v })); else e.target.value = current.name }} />
          {blocks.length === 0 && <p className="muted small">В шаблоне нет блоков. Добавьте их ниже.</p>}
          {blocks.map((b, i) => (
            <div key={current.id + ':' + i + ':' + b.kind + ':' + b.title} className="line">
              <span className="muted">{BLOCK_LABEL[b.kind]}</span>
              <input className="field" defaultValue={b.title} placeholder="Заголовок блока" aria-label={'Заголовок блока ' + (i + 1)}
                onBlur={e => { if (e.target.value.trim() !== b.title) void setBlocks(blocks.map((x, j) => j === i ? { ...x, title: e.target.value } : x)) }} />
              <button type="button" className="more shown" aria-label="Поднять блок" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="more shown" aria-label="Опустить блок" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="more shown" aria-label="Убрать блок" onClick={() => void setBlocks(blocks.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <select className="field" value="" aria-label="Добавить блок в шаблон" onChange={e => { const kind = e.target.value as BlockKind; if (kind) void setBlocks([...blocks, { kind, title: '' }]) }}>
            <option value="">＋ Добавить блок…</option>
            {ADDABLE_BLOCKS.map(k => <option key={k} value={k}>{BLOCK_LABEL[k]}</option>)}
          </select>
          <p className="muted small">Блоки копируются в новые карточки этого типа. Уже созданные карточки не меняются.</p>
        </div>
      )}
      {ownArchived.length > 0 && (
        <>
          <div className="line"><b className="muted">Архив шаблонов</b></div>
          {ownArchived.map(t => (
            <div key={t.id} className="trow"><span className="name muted">{t.name}</span>
              <button type="button" className="more shown" aria-label="Восстановить" onClick={() => void run(() => templatesRepo.restore(t.id))}>↩</button>
              <button type="button" className="more shown" aria-label="Удалить навсегда" onClick={() => { if (window.confirm(`Удалить шаблон «${t.name}» навсегда?`)) void run(() => templatesRepo.deletePermanently(t.id)) }}>✕</button>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

import { db } from './db'
import { uuid7 } from './id'
import { ADDABLE_BLOCKS } from './blocks'
import { typeChain } from './resolve'
import type { CardType, Id, Template, TemplateBlock, TemplateLayout } from './model'

const now = () => Date.now()
const byCreated = (a: Template, b: Template) => a.createdAt - b.createdAt

export function cleanLayout(layout: TemplateLayout): TemplateLayout {
  if (!layout || !Array.isArray(layout.blocks)) throw new Error('Раскладка шаблона задана неверно')
  return {
    blocks: layout.blocks.map(b => {
      if (!ADDABLE_BLOCKS.includes(b.kind)) throw new Error('Этот блок нельзя использовать в шаблоне')
      return { kind: b.kind, title: (b.title ?? '').trim() }
    }),
  }
}

export function pickDefaultTemplate(typeId: Id, types: CardType[], templates: Template[]): Template | undefined {
  for (const t of typeChain(typeId, types).reverse()) {
    const found = templates.find(x => x.typeId === t.id && x.isDefault && !x.archivedAt)
    if (found) return found
  }
  return undefined
}

async function requireTemplate(id: Id): Promise<Template> {
  const t = await db.templates.get(id)
  if (!t) throw new Error('Шаблон не найден')
  return t
}

const activeOfType = async (typeId: Id) => (await db.templates.where('typeId').equals(typeId).filter(t => !t.archivedAt).toArray()).sort(byCreated)

export const templatesRepo = {
  listActive: async (worldId: Id): Promise<Template[]> => (await db.templates.filter(t => t.worldId === worldId && !t.archivedAt).toArray()).sort(byCreated),
  listArchive: async (worldId: Id): Promise<Template[]> => (await db.templates.filter(t => t.worldId === worldId && !!t.archivedAt).toArray()).sort(byCreated),
  async create(worldId: Id, typeId: Id, name: string, blocks: TemplateBlock[] = []): Promise<Template> {
    const type = await db.cardTypes.get(typeId)
    if (!type || type.archivedAt) throw new Error('Тип не найден')
    const title = name.trim()
    if (!title) throw new Error('Название шаблона не может быть пустым')
    const hasDefault = (await activeOfType(typeId)).some(t => t.isDefault)
    const t = now()
    const rec: Template = { id: uuid7(), worldId, typeId, name: title, mode: 'free', layout: cleanLayout({ blocks }), isDefault: hasDefault ? undefined : true, createdAt: t, updatedAt: t }
    await db.templates.add(rec)
    return rec
  },
  async update(id: Id, patch: { name?: string; layout?: TemplateLayout }) {
    await requireTemplate(id)
    const next: Partial<Template> = { updatedAt: now() }
    if (patch.name !== undefined) {
      if (!patch.name.trim()) throw new Error('Название шаблона не может быть пустым')
      next.name = patch.name.trim()
    }
    if (patch.layout) next.layout = cleanLayout(patch.layout)
    await db.templates.update(id, next)
  },
  async setDefault(id: Id) {
    const tpl = await requireTemplate(id)
    if (tpl.archivedAt) throw new Error('Шаблон в архиве')
    await db.transaction('rw', db.templates, async () => {
      await db.templates.where('typeId').equals(tpl.typeId).filter(t => !!t.isDefault && t.id !== id).modify({ isDefault: undefined })
      await db.templates.update(id, { isDefault: true, updatedAt: now() })
    })
  },
  async archive(id: Id) {
    const tpl = await requireTemplate(id)
    if (tpl.archivedAt) return
    await db.transaction('rw', db.templates, async () => {
      await db.templates.update(id, { archivedAt: now(), isDefault: undefined, updatedAt: now() })
      if (tpl.isDefault) {
        const next = (await activeOfType(tpl.typeId)).find(t => t.id !== id)
        if (next) await db.templates.update(next.id, { isDefault: true })
      }
    })
  },
  async restore(id: Id) {
    const tpl = await requireTemplate(id)
    if (!tpl.archivedAt) return
    const noDefault = !(await activeOfType(tpl.typeId)).some(t => t.isDefault)
    await db.templates.update(id, { archivedAt: undefined, isDefault: noDefault ? true : undefined, updatedAt: now() })
  },
  async deletePermanently(id: Id) {
    const tpl = await db.templates.get(id)
    if (!tpl) return
    if (!tpl.archivedAt) throw new Error('Сначала переместите шаблон в архив')
    await db.templates.delete(id)
  },
}

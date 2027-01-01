import { db } from './db'
import { uuid7 } from './id'
import { itemsRepo } from './repos'
import { normalizeCrop } from './crop'
import type { BlockKind, CardBlock, CardLayout, CoverCrop, Id, Item } from './model'

import { ADDABLE_BLOCKS, TOOL_TITLE, isToolBlock } from './blocks'
import { typesRepo } from './types.repo'
import { templatesRepo, pickDefaultTemplate } from './templates.repo'

export { TOOL_BLOCKS, ADDABLE_BLOCKS, TOOL_TITLE, isToolBlock } from './blocks'
export type { ToolBlockKind } from './blocks'

export function defaultTitle(typeName?: string): string {
  const name = typeName?.trim()
  if (!name) return 'Новая карточка'
  const first = name.split(/\s+/)[0].toLowerCase()
  const feminine = /(а|я)$/.test(first) || /ость$/.test(first)
  const neuter = /(о|е|ё)$/.test(first)
  return `${feminine ? 'Новая' : neuter ? 'Новое' : 'Новый'} ${name}`
}

export function cleanAliases(list: string[]): string[] {
  const seen = new Set<string>(), out: string[] = []
  for (const raw of list) {
    const a = raw.trim()
    const key = a.toLowerCase()
    if (a && !seen.has(key)) { seen.add(key); out.push(a) }
  }
  return out
}

async function requireCard(id: Id): Promise<Item> {
  const it = await db.items.get(id)
  if (!it || it.kind !== 'card') throw new Error('Карточка не найдена')
  return it
}

export const cardRepo = {
  async create(worldId: Id, title: string, typeId?: Id, parentId: Id | null = null): Promise<Item> {
    const card = await itemsRepo.create(worldId, 'card', title, parentId, typeId ? { typeId } : {})
    await cardRepo.applyDefaultTemplate(card.id)
    return card
  },
  async applyTemplate(cardId: Id, templateId: Id): Promise<number> {
    await requireCard(cardId)
    const tpl = await db.templates.get(templateId)
    if (!tpl || tpl.archivedAt) throw new Error('Шаблон не найден')
    const layout = await cardRepo.getLayout(cardId)
    const added: CardBlock[] = tpl.layout.blocks.map(b => ({ id: uuid7(), kind: b.kind, title: b.title, ...(b.kind === 'note' ? { text: '' } : {}) }))
    if (added.length) await cardRepo.saveLayout(cardId, { blocks: [...layout.blocks, ...added] })
    return added.length
  },
  async applyDefaultTemplate(cardId: Id): Promise<number> {
    const card = await requireCard(cardId)
    if (!card.typeId) return 0
    const [types, templates] = await Promise.all([typesRepo.listActive(card.worldId), templatesRepo.listActive(card.worldId)])
    const tpl = pickDefaultTemplate(card.typeId, types, templates)
    return tpl ? cardRepo.applyTemplate(cardId, tpl.id) : 0
  },
  async setAliases(id: Id, aliases: string[]) {
    await requireCard(id)
    await itemsRepo.update(id, { aliases: cleanAliases(aliases) })
  },
  async setHiddenFromWiki(id: Id, hidden: boolean) {
    await requireCard(id)
    await itemsRepo.update(id, { hiddenFromWiki: hidden || undefined })
  },
  async setCover(id: Id, mediaId: Id, crop: CoverCrop) {
    await requireCard(id)
    const media = await db.media.get(mediaId)
    if (!media || media.kind !== 'image') throw new Error('Обложкой может быть только изображение')
    if (media.archivedAt) throw new Error('Файл в архиве')
    await itemsRepo.update(id, { coverMediaId: mediaId, coverCrop: normalizeCrop(crop) })
  },
  async setCrop(id: Id, crop: CoverCrop) {
    const it = await requireCard(id)
    if (!it.coverMediaId) throw new Error('У карточки нет изображения')
    await itemsRepo.update(id, { coverCrop: normalizeCrop(crop) })
  },
  async setPortrait(id: Id, portrait: boolean) {
    await requireCard(id)
    await itemsRepo.update(id, { coverPortrait: portrait || undefined })
  },
  async removeCover(id: Id) {
    await requireCard(id)
    await itemsRepo.update(id, { coverMediaId: undefined, coverCrop: undefined, coverPortrait: undefined })
  },

  async getLayout(id: Id): Promise<CardLayout> {
    const rec = await db.itemData.get(id)
    const data = rec?.data as Partial<CardLayout> | undefined
    return { blocks: Array.isArray(data?.blocks) ? data.blocks : [] }
  },
  async saveLayout(id: Id, layout: CardLayout) {
    await db.itemData.put({ itemId: id, data: layout })
    await itemsRepo.update(id, {})
  },
  async addBlock(id: Id, kind: BlockKind): Promise<CardBlock> {
    await requireCard(id)
    if (!ADDABLE_BLOCKS.includes(kind)) throw new Error('Этот блок появится после подключения редактора текста и медиатеки')
    const layout = await cardRepo.getLayout(id)
    const block: CardBlock = { id: uuid7(), kind, title: '', ...(kind === 'note' ? { text: '' } : {}) }
    await cardRepo.saveLayout(id, { blocks: [...layout.blocks, block] })
    return block
  },
  async updateBlock(id: Id, blockId: Id, patch: { title?: string; text?: string }) {
    const layout = await cardRepo.getLayout(id)
    if (!layout.blocks.some(b => b.id === blockId)) throw new Error('Блок не найден')
    await cardRepo.saveLayout(id, { blocks: layout.blocks.map(b => b.id === blockId ? { ...b, ...patch } : b) })
  },
  async removeBlock(id: Id, blockId: Id) {
    const layout = await cardRepo.getLayout(id)
    await cardRepo.saveLayout(id, { blocks: layout.blocks.filter(b => b.id !== blockId) })
  },
  async moveBlock(id: Id, blockId: Id, delta: -1 | 1) {
    const blocks = [...(await cardRepo.getLayout(id)).blocks]
    const i = blocks.findIndex(b => b.id === blockId), j = i + delta
    if (i < 0 || j < 0 || j >= blocks.length) return
    ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
    await cardRepo.saveLayout(id, { blocks })
  },
  async linkBlock(id: Id, blockId: Id, refId: Id | undefined) {
    const layout = await cardRepo.getLayout(id)
    const block = layout.blocks.find(b => b.id === blockId)
    if (!block) throw new Error('Блок не найден')
    if (!isToolBlock(block.kind)) throw new Error('Этот блок не связывается с элементом')
    if (refId) {
      const target = await db.items.get(refId)
      if (!target || target.kind !== block.kind) throw new Error('Элемент другого вида')
      if (target.archivedAt) throw new Error('Элемент в архиве')
    }
    await cardRepo.saveLayout(id, { blocks: layout.blocks.map(b => b.id === blockId ? { ...b, refId } : b) })
  },
  async createLinked(id: Id, blockId: Id): Promise<Item> {
    const card = await requireCard(id)
    const block = (await cardRepo.getLayout(id)).blocks.find(b => b.id === blockId)
    if (!block || !isToolBlock(block.kind)) throw new Error('Блок не найден')
    const created = await itemsRepo.create(card.worldId, block.kind, TOOL_TITLE[block.kind], card.parentId)
    await cardRepo.linkBlock(id, blockId, created.id)
    return created
  },
}

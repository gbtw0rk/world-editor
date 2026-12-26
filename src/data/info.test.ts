import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from './db'
import { itemsRepo, worldsRepo, exportWorld } from './repos'
import { mediaRepo } from './media.repo'
import { cardRepo } from './card.repo'
import { typesRepo } from './types.repo'
import { templatesRepo } from './templates.repo'
import { fitCrop } from './crop'

beforeEach(async () => { await Promise.all(db.tables.map(t => t.clear())) })

const mk = async (id = 'w') => worldsRepo.create({ id, name: 'Мир', genre: 'Фэнтези', mood: 'x', purposes: [], start: 'world' })
const png = (b: number[], name = 'a.png') => new File([new Uint8Array(b)], name, { type: 'image/png' })

describe('переименование мира', () => {
  it('имя обрезается, пустое и неизвестный мир отклоняются', async () => {
    const w = await mk()
    await worldsRepo.rename(w.id, '  Новый мир ')
    expect((await db.worlds.get(w.id))!.name).toBe('Новый мир')
    await expect(worldsRepo.rename(w.id, '  ')).rejects.toThrow('не может быть пустым')
    await expect(worldsRepo.rename('нет', 'X')).rejects.toThrow('Мир не найден')
  })
})

describe('файлы мира', () => {
  it('используемый файл в архив не уходит, неиспользуемый уходит и удаляется только из архива', async () => {
    const w = await mk()
    const card = await itemsRepo.create(w.id, 'card', 'Арен')
    const used = await mediaRepo.add(w.id, png([1])), free = await mediaRepo.add(w.id, png([2], 'b.png'))
    await cardRepo.setCover(card.id, used.id, fitCrop('free', 10, 10))
    expect(await mediaRepo.usage(used.id)).toBe(1)
    await expect(mediaRepo.archive(used.id)).rejects.toThrow('используется (1)')
    await mediaRepo.archive(free.id)
    expect((await mediaRepo.listActive(w.id)).map(m => m.id)).toEqual([used.id])
    expect((await mediaRepo.listArchive(w.id)).map(m => m.id)).toEqual([free.id])
    await expect(mediaRepo.deletePermanently(used.id)).rejects.toThrow('в архив')
    await mediaRepo.deletePermanently(free.id)
    expect(await db.media.get(free.id)).toBeUndefined()
  })
  it('повторная загрузка архивного файла возвращает его, архивный файл не годится для обложки', async () => {
    const w = await mk()
    const card = await itemsRepo.create(w.id, 'card', 'Арен')
    const m = await mediaRepo.add(w.id, png([5]))
    await mediaRepo.archive(m.id)
    await expect(cardRepo.setCover(card.id, m.id, fitCrop('free', 10, 10))).rejects.toThrow('в архиве')
    const again = await mediaRepo.add(w.id, png([5], 'copy.png'))
    expect(again.id).toBe(m.id)
    expect((await db.media.get(m.id))!.archivedAt).toBeUndefined()
    expect(await db.media.count()).toBe(1)
  })
  it('обложка мира учитывается как использование', async () => {
    const w = await mk()
    const m = await mediaRepo.add(w.id, png([7]))
    await db.worlds.update(w.id, { coverMediaId: m.id })
    expect(await mediaRepo.usage(m.id)).toBe(1)
    await expect(mediaRepo.archive(m.id)).rejects.toThrow('используется')
  })
})

describe('экспорт мира', () => {
  it('содержит шаблоны, макеты карточек и описания файлов без самих файлов', async () => {
    const w = await mk()
    const t = await typesRepo.create(w.id, 'Лор')
    await templatesRepo.create(w.id, t.id, 'Лор', [{ kind: 'note', title: 'Суть' }])
    const card = await cardRepo.create(w.id, 'Миф', t.id)
    await mediaRepo.add(w.id, png([9]))
    const data = await exportWorld(w.id)
    expect(data.world?.name).toBe('Мир')
    expect(data.templates).toHaveLength(1)
    expect(data.itemData.some(d => d.itemId === card.id)).toBe(true)
    expect(data.media).toHaveLength(1)
    expect('blob' in data.media[0]).toBe(false)
    expect(() => JSON.stringify(data)).not.toThrow()
  })
})

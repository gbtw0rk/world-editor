import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from './db'
import { itemsRepo } from './repos'
import { mediaRepo } from './media.repo'
import { cardRepo, cleanAliases, defaultTitle } from './card.repo'
import { coverPlacement, fitCrop, moveCrop, normalizeCrop, resizeCrop } from './crop'
import { STANDARD_TYPES } from './seed'

const W = 'w'
beforeEach(async () => { await Promise.all(db.tables.map(t => t.clear())) })

const png = (bytes: number[], name = 'a.png') => new File([new Uint8Array(bytes)], name, { type: 'image/png' })

describe('название по умолчанию и псевдонимы', () => {
  it('род подбирается по первому слову типа', () => {
    expect(defaultTitle()).toBe('Новая карточка')
    expect(defaultTitle('Персонаж')).toBe('Новый Персонаж')
    expect(defaultTitle('Фракция')).toBe('Новая Фракция')
    expect(defaultTitle('Местоположение')).toBe('Новое Местоположение')
    expect(defaultTitle('Система магии')).toBe('Новая Система магии')
    expect(defaultTitle('Достопримечательность')).toBe('Новая Достопримечательность')
    expect(defaultTitle('  ')).toBe('Новая карточка')
  })
  it('псевдонимы очищаются от пустых и повторов без учёта регистра', async () => {
    expect(cleanAliases([' Тень ', 'тень', '', 'Лис'])).toEqual(['Тень', 'Лис'])
    const c = await itemsRepo.create(W, 'card', 'Арен')
    await cardRepo.setAliases(c.id, ['Ворон', 'ворон', ' Серый '])
    expect((await db.items.get(c.id))!.aliases).toEqual(['Ворон', 'Серый'])
  })
  it('псевдонимы доступны только у карточек', async () => {
    const f = await itemsRepo.create(W, 'folder', 'Папка')
    await expect(cardRepo.setAliases(f.id, ['x'])).rejects.toThrow('Карточка не найдена')
  })
})

describe('скрытие из вики', () => {
  it('включается и снимается', async () => {
    const c = await itemsRepo.create(W, 'card', 'Арен')
    await cardRepo.setHiddenFromWiki(c.id, true)
    expect((await db.items.get(c.id))!.hiddenFromWiki).toBe(true)
    await cardRepo.setHiddenFromWiki(c.id, false)
    expect((await db.items.get(c.id))!.hiddenFromWiki).toBeUndefined()
  })
})

describe('обложка', () => {
  it('одинаковые файлы хранятся один раз в мире', async () => {
    const a = await mediaRepo.add(W, png([1, 2, 3]))
    const b = await mediaRepo.add(W, png([1, 2, 3], 'b.png'))
    const other = await mediaRepo.add('w2', png([1, 2, 3]))
    expect(b.id).toBe(a.id)
    expect(other.id).not.toBe(a.id)
    expect(await db.media.count()).toBe(2)
  })
  it('обложка задаётся, обрезается, переключается в портретный режим и удаляется', async () => {
    const c = await itemsRepo.create(W, 'card', 'Арен')
    const m = await mediaRepo.add(W, png([9, 9]))
    await cardRepo.setCover(c.id, m.id, fitCrop('3:4', 800, 600))
    const it = (await db.items.get(c.id))!
    expect(it.coverMediaId).toBe(m.id)
    expect(it.coverCrop!.ratio).toBe('3:4')
    await cardRepo.setCrop(c.id, { ratio: 'free', x: 0.1, y: 0.1, w: 0.5, h: 0.5 })
    await cardRepo.setPortrait(c.id, true)
    expect((await db.items.get(c.id))!.coverPortrait).toBe(true)
    await cardRepo.removeCover(c.id)
    const after = (await db.items.get(c.id))!
    expect([after.coverMediaId, after.coverCrop, after.coverPortrait]).toEqual([undefined, undefined, undefined])
    expect(await db.media.get(m.id)).toBeTruthy()
  })
  it('не изображение и выход за границы отклоняются', async () => {
    const c = await itemsRepo.create(W, 'card', 'Арен')
    const audio = await mediaRepo.add(W, new File([new Uint8Array([5])], 's.mp3', { type: 'audio/mpeg' }))
    await expect(cardRepo.setCover(c.id, audio.id, fitCrop('free', 10, 10))).rejects.toThrow('только изображение')
    await expect(cardRepo.setCrop(c.id, fitCrop('free', 10, 10))).rejects.toThrow('нет изображения')
    const m = await mediaRepo.add(W, png([7]))
    await expect(cardRepo.setCover(c.id, m.id, { ratio: 'free', x: 0.6, y: 0, w: 0.6, h: 1 })).rejects.toThrow('выходит за пределы')
  })
})

describe('математика обрезки', () => {
  it('рамка с фиксированным соотношением вписывается в изображение', () => {
    const wide = fitCrop('1:1', 1000, 500), tall = fitCrop('4:3', 300, 600)
    expect(wide.h).toBeCloseTo(1); expect(wide.w * 1000).toBeCloseTo(wide.h * 500)
    expect(tall.w).toBeCloseTo(1); expect((tall.w * 300) / (tall.h * 600)).toBeCloseTo(4 / 3)
    expect(fitCrop('free', 10, 10)).toEqual({ ratio: 'free', x: 0, y: 0, w: 1, h: 1 })
  })
  it('перемещение и изменение размера не выходят за изображение и держат соотношение', () => {
    const c = fitCrop('3:4', 800, 600)
    const moved = moveCrop(c, 5, -5)
    expect(moved.x + moved.w).toBeLessThanOrEqual(1 + 1e-9); expect(moved.y).toBe(0)
    const small = { ...c, x: 0.1, y: 0.1, w: 0.2, h: 0.2 * (800 / 600) / (3 / 4) }
    const bigger = resizeCrop(small, 0.9, 0.9, 800, 600)
    expect(bigger.x + bigger.w).toBeLessThanOrEqual(1 + 1e-9); expect(bigger.y + bigger.h).toBeLessThanOrEqual(1 + 1e-9)
    expect((bigger.w * 800) / (bigger.h * 600)).toBeCloseTo(3 / 4)
    const free = resizeCrop({ ratio: 'free', x: 0.2, y: 0.2, w: 0.1, h: 0.1 }, 0.7, 0.4, 100, 100)
    expect(free.w).toBeCloseTo(0.5); expect(free.h).toBeCloseTo(0.2)
  })
  it('нормализация отвергает мусор', () => {
    expect(() => normalizeCrop({ ratio: 'free', x: NaN, y: 0, w: 1, h: 1 })).toThrow()
    expect(() => normalizeCrop({ ratio: 'free', x: 0, y: 0, w: 0.01, h: 1 })).toThrow()
    expect(normalizeCrop({ ratio: 'free', x: 0, y: 0, w: 1, h: 1 })).toEqual({ ratio: 'free', x: 0, y: 0, w: 1, h: 1 })
  })
  it('размещение изображения в рамке покрывает её целиком', () => {
    const full = coverPlacement({ ratio: 'free', x: 0, y: 0, w: 1, h: 1 }, 400, 300, 4 / 3)
    expect(full.width).toBeCloseTo(100); expect(full.height).toBeCloseTo(100); expect(full.left).toBeCloseTo(0); expect(full.top).toBeCloseTo(0)
    const cases = [
      { crop: { ratio: 'free' as const, x: 0.1, y: 0.2, w: 0.5, h: 0.6 }, A: 4.27 },
      { crop: { ratio: 'free' as const, x: 0.3, y: 0.1, w: 0.4, h: 0.1 }, A: 0.75 },
      { crop: { ratio: 'free' as const, x: 0, y: 0, w: 0.2, h: 0.9 }, A: 1 },
    ]
    for (const { crop, A } of cases) {
      const p = coverPlacement(crop, 800, 600, A)
      expect(p.left).toBeLessThanOrEqual(1e-6); expect(p.top).toBeLessThanOrEqual(1e-6)
      expect(p.left + p.width).toBeGreaterThanOrEqual(100 - 1e-6); expect(p.top + p.height).toBeGreaterThanOrEqual(100 - 1e-6)
    }
  })
})

describe('блоки карточки', () => {
  it('блоки добавляются, переименовываются, переставляются и удаляются', async () => {
    const c = await itemsRepo.create(W, 'card', 'Арен')
    const a = await cardRepo.addBlock(c.id, 'note'), b = await cardRepo.addBlock(c.id, 'map')
    await cardRepo.updateBlock(c.id, a.id, { title: 'Заметка', text: 'Привет' })
    await cardRepo.moveBlock(c.id, b.id, -1)
    await cardRepo.moveBlock(c.id, b.id, -1)
    let blocks = (await cardRepo.getLayout(c.id)).blocks
    expect(blocks.map(x => x.kind)).toEqual(['map', 'note'])
    expect(blocks[1]).toMatchObject({ title: 'Заметка', text: 'Привет' })
    await cardRepo.removeBlock(c.id, b.id)
    blocks = (await cardRepo.getLayout(c.id)).blocks
    expect(blocks).toHaveLength(1)
  })
  it('блоки текста и медиа пока не создаются', async () => {
    const c = await itemsRepo.create(W, 'card', 'Арен')
    await expect(cardRepo.addBlock(c.id, 'text')).rejects.toThrow('появится')
    await expect(cardRepo.addBlock(c.id, 'media')).rejects.toThrow('появится')
  })
  it('блок карты связывается с существующей картой и создаёт новую рядом с карточкой', async () => {
    const folder = await itemsRepo.create(W, 'folder', 'Места')
    const c = await itemsRepo.create(W, 'card', 'Арен', folder.id)
    const map = await itemsRepo.create(W, 'map', 'Север'), canvas = await itemsRepo.create(W, 'canvas', 'Доска')
    const b = await cardRepo.addBlock(c.id, 'map')
    await cardRepo.linkBlock(c.id, b.id, map.id)
    expect((await cardRepo.getLayout(c.id)).blocks[0].refId).toBe(map.id)
    await expect(cardRepo.linkBlock(c.id, b.id, canvas.id)).rejects.toThrow('другого вида')
    await itemsRepo.archive(map.id)
    await expect(cardRepo.linkBlock(c.id, b.id, map.id)).rejects.toThrow('в архиве')
    const created = await cardRepo.createLinked(c.id, b.id)
    expect(created).toMatchObject({ kind: 'map', title: 'Новая карта', parentId: folder.id })
    expect((await cardRepo.getLayout(c.id)).blocks[0].refId).toBe(created.id)
    await cardRepo.linkBlock(c.id, b.id, undefined)
    expect((await cardRepo.getLayout(c.id)).blocks[0].refId).toBeUndefined()
    const n = await cardRepo.addBlock(c.id, 'note')
    await expect(cardRepo.linkBlock(c.id, n.id, map.id)).rejects.toThrow('не связывается')
  })
  it('макет карточки удаляется вместе с ней', async () => {
    const c = await itemsRepo.create(W, 'card', 'Арен')
    await cardRepo.addBlock(c.id, 'note')
    await itemsRepo.archive(c.id); await itemsRepo.deletePermanently(c.id)
    expect(await db.itemData.get(c.id)).toBeUndefined()
  })
})

describe('начальные типы', () => {
  it('у местоположения есть подтипы, подтверждённые скриншотами', () => {
    const loc = STANDARD_TYPES.find(t => t.name === 'Местоположение')!
    expect(loc.sub).toEqual(['Королевство', 'Город', 'Деревня', 'Подземелье', 'Достопримечательность', 'Регион'])
  })
})

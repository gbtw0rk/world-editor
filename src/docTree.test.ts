import { describe, it, expect } from 'vitest'
import { buildRows, descendantIds, matches, moveTargets, rangeBetween, sortItems, typeWithDescendants, isFiltering, EMPTY_FILTER } from './docTree'
import type { CardType, Item } from './data/model'

let n = 0
const item = (title: string, kind: Item['kind'] = 'card', extra: Partial<Item> = {}): Item => {
  n++
  return { id: 'i' + n, worldId: 'w', kind, title, parentId: null, props: {}, aliases: [], sortKey: n, createdAt: n, updatedAt: n, ...extra }
}
const type = (id: string, parentId?: string): CardType => ({ id, worldId: 'w', name: id, parentId, createdAt: 0, updatedAt: 0 } as CardType)

describe('сортировка', () => {
  const a = item('Яблоко'), b = item('арка'), c = item('Папка', 'folder'), d = item('Глава 10'), e = item('Глава 2')
  it('по названию без учёта регистра и с числами по значению, папки сверху по выбору', () => {
    expect(sortItems([a, b, d, e], 'name', false).map(x => x.title)).toEqual(['арка', 'Глава 2', 'Глава 10', 'Яблоко'])
    expect(sortItems([a, c, b], 'name', true).map(x => x.title)).toEqual(['Папка', 'арка', 'Яблоко'])
    expect(sortItems([a, c, b], 'name', false).map(x => x.title)).toEqual(['арка', 'Папка', 'Яблоко'])
  })
  it('новые и изменённые идут первыми, ручной порядок это порядок создания', () => {
    const x = item('x', 'card', { createdAt: 1, updatedAt: 50, sortKey: 3 }), y = item('y', 'card', { createdAt: 2, updatedAt: 10, sortKey: 1 })
    expect(sortItems([x, y], 'created', false).map(i => i.title)).toEqual(['y', 'x'])
    expect(sortItems([x, y], 'updated', false).map(i => i.title)).toEqual(['x', 'y'])
    expect(sortItems([x, y], 'manual', false).map(i => i.title)).toEqual(['y', 'x'])
  })
})

describe('фильтр и поиск', () => {
  const hero = item('Арен', 'card', { typeId: 't-hero', aliases: ['Ворон'] }), mage = item('Мара', 'card', { typeId: 't-mage' }), city = item('Город', 'card', { typeId: 't-city' }), doc = item('Хроника', 'document')
  const types = [type('t-char'), type('t-hero', 't-char'), type('t-mage', 't-char'), type('t-city')]
  it('поиск идёт по названию и псевдонимам', () => {
    expect(matches(hero, { ...EMPTY_FILTER, query: 'ворон' }, null)).toBe(true)
    expect(matches(hero, { ...EMPTY_FILTER, query: 'мара' }, null)).toBe(false)
    expect(isFiltering(EMPTY_FILTER)).toBe(false)
    expect(isFiltering({ ...EMPTY_FILTER, query: '  ' })).toBe(false)
  })
  it('фильтр по виду и по типу с подтипами даёт плоский список', () => {
    const items = [hero, mage, city, doc]
    expect(buildRows(items, {}, { ...EMPTY_FILTER, kinds: ['document'] }, 'name', false, types).map(r => r.item.title)).toEqual(['Хроника'])
    const char = buildRows(items, {}, { ...EMPTY_FILTER, typeId: 't-char' }, 'name', false, types)
    expect(char.map(r => r.item.title)).toEqual(['Арен', 'Мара'])
    expect(char.every(r => r.depth === 0)).toBe(true)
    expect([...typeWithDescendants('t-char', types)].sort()).toEqual(['t-char', 't-hero', 't-mage'])
  })
})

describe('дерево', () => {
  it('показывает только раскрытые папки, сирота без родителя уходит в корень', () => {
    const f = item('Места', 'folder'), inner = item('Север', 'folder', { parentId: f.id }), leaf = item('Форт', 'card', { parentId: inner.id }), orphan = item('Сирота', 'card', { parentId: 'нет' })
    const items = [f, inner, leaf, orphan]
    expect(buildRows(items, {}, EMPTY_FILTER, 'manual', true, []).map(r => [r.item.title, r.depth])).toEqual([['Места', 0], ['Сирота', 0]])
    const rows = buildRows(items, { [f.id]: true, [inner.id]: true }, EMPTY_FILTER, 'manual', true, [])
    expect(rows.map(r => [r.item.title, r.depth])).toEqual([['Места', 0], ['Север', 1], ['Форт', 2], ['Сирота', 0]])
  })
})

describe('выбор диапазона и цели переноса', () => {
  it('диапазон берётся в любом направлении', () => {
    expect(rangeBetween(['a', 'b', 'c', 'd'], 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeBetween(['a', 'b', 'c', 'd'], 'c', 'a')).toEqual(['a', 'b', 'c'])
    expect(rangeBetween(['a', 'b'], 'x', 'b')).toEqual(['b'])
  })
  it('цели переноса исключают выбранные папки и их потомков', () => {
    const f1 = item('А', 'folder'), f2 = item('Б', 'folder', { parentId: f1.id }), f3 = item('В', 'folder'), card = item('К', 'card')
    const items = [f1, f2, f3, card]
    expect(moveTargets(items, new Set([card.id])).map(t => [t.title, t.depth])).toEqual([['А', 0], ['Б', 1], ['В', 0]])
    expect(moveTargets(items, new Set([f1.id])).map(t => t.title)).toEqual(['В'])
    expect([...descendantIds(items, f1.id)]).toEqual([f2.id])
  })
})

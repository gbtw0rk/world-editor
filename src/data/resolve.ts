import type { CardType, Id, PropertyDef, TypeProp } from './model'

export interface ResolvedProp {
  def: PropertyDef
  order: number
  /** Тип, к которому свойство привязано напрямую (у унаследованных это предок). */
  inheritedFrom: Id
  overrides: Record<string, unknown>
  /** def.config с наложенными переопределениями (самый глубокий тип побеждает). */
  config: Record<string, unknown>
}

/** Цепочка от корневой категории до типа. Защита от циклов. */
export function typeChain(typeId: Id, types: CardType[]): CardType[] {
  const byId = new Map(types.map(t => [t.id, t]))
  const chain: CardType[] = [], seen = new Set<Id>()
  let cur = byId.get(typeId)
  while (cur && !seen.has(cur.id)) { seen.add(cur.id); chain.unshift(cur); cur = cur.parentId ? byId.get(cur.parentId) : undefined }
  return chain
}

/**
 * Набор свойств типа: свойства предков идут первыми, затем свои. Если свойство привязано на нескольких уровнях,
 * позиция остаётся от самого верхнего, а переопределения берутся от самого глубокого. Архивные определения пропускаются.
 * Переопределения не могут менять базовый тип значения (ключ `type` игнорируется).
 */
export function resolveTypeProps(typeId: Id, types: CardType[], defs: PropertyDef[], typeProps: TypeProp[]): ResolvedProp[] {
  const defById = new Map(defs.map(d => [d.id, d]))
  const out = new Map<Id, ResolvedProp>()
  for (const t of typeChain(typeId, types)) {
    const mine = typeProps.filter(tp => tp.typeId === t.id).sort((a, b) => a.order - b.order)
    for (const tp of mine) {
      const def = defById.get(tp.propertyId)
      if (!def || def.archivedAt) continue
      const { type: _ignored, ...overrides } = tp.overrides ?? {}
      const prev = out.get(def.id)
      const merged = { ...(prev?.overrides ?? {}), ...overrides }
      out.set(def.id, {
        def, order: prev?.order ?? out.size, inheritedFrom: prev?.inheritedFrom ?? t.id,
        overrides: merged, config: { ...def.config, ...merged },
      })
    }
  }
  return [...out.values()].sort((a, b) => a.order - b.order)
}

/** Значения карточки, видимые для её типа, и скрытые (свойства, которых у типа нет; не удаляются). */
export function splitProps(props: Record<Id, unknown>, resolved: ResolvedProp[]) {
  const ids = new Set(resolved.map(r => r.def.id))
  const visible: Record<Id, unknown> = {}, hidden: Record<Id, unknown> = {}
  for (const [k, v] of Object.entries(props)) (ids.has(k) ? visible : hidden)[k] = v
  return { visible, hidden }
}

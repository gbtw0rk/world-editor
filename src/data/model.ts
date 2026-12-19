import type { WorldInfo } from '../types'
export type Id = string
export interface Stamped { id: Id; worldId: Id; createdAt: number; updatedAt: number }

export interface WorldRec extends WorldInfo { mainCalendarId: Id; coverMediaId?: Id; /** Когда в мир добавлены начальные типы (повторно не добавляются, даже если пользователь их удалил). */ typesSeededAt?: number; createdAt: number; updatedAt: number }

export type ItemKind = 'folder' | 'card' | 'document' | 'map' | 'canvas' | 'timeline' | 'tree'
/** Единое дерево: папки, карточки, документы и инструменты. archivedAt задан, пока элемент в архиве. */
export interface Item extends Stamped {
  kind: ItemKind; parentId: Id | null; title: string
  typeId?: Id; templateId?: Id
  content?: unknown                  // JSON редактора (Tiptap)
  props: Record<Id, unknown>         // значения свойств по id определения
  aliases: string[]; coverMediaId?: Id; pinned?: boolean
  sortKey: number; archivedAt?: number
}
export interface ItemData { itemId: Id; data: unknown }   // тяжёлые данные инструментов

export interface CardType extends Stamped { parentId: Id | null; name: string; icon?: string; color?: string; archivedAt?: number }
export type PropType = 'text' | 'longtext' | 'select' | 'multiselect' | 'number' | 'date' | 'link' | 'links' | 'url' | 'file' | 'color' | 'bool'
export interface PropertyDef extends Stamped { name: string; type: PropType; config: Record<string, unknown>; scope: 'global' | 'type'; ownerTypeId?: Id; archivedAt?: number }
export interface TypeProp { typeId: Id; propertyId: Id; order: number; overrides?: Record<string, unknown> }
export interface Template extends Stamped { typeId: Id; name: string; mode: 'managed' | 'free'; layout: unknown }

export interface RelationType extends Stamped {
  name: string; inverseName?: string; directed: boolean
  allowedFrom?: Id[]; allowedTo?: Id[]
  maxFrom?: number; maxTo?: number; validation: 'block' | 'warn'; color?: string
}
export interface Relation extends Stamped { typeId: Id; fromId: Id; toId: Id; note?: string; start?: FDate; end?: FDate; startKey?: number; endKey?: number; props?: Record<Id, unknown> }
/** via: откуда связь. 'text' пересобирается по тексту, 'prop' идёт из свойства-ссылки (propertyId) и при пересборке текста не трогается. */
export interface Mention { id: Id; worldId: Id; fromId: Id; toId: Id; via?: 'text' | 'prop'; propertyId?: Id }
export interface Tag extends Stamped { name: string; color?: string }
export interface ItemTag { itemId: Id; tagId: Id }
export interface Media extends Stamped { kind: 'image' | 'audio' | 'video' | 'file'; mime: string; size: number; hash: string; blob: Blob; name: string }
export interface Revision { id: Id; itemId: Id; createdAt: number; label?: string; content: unknown }

// Календари
export interface Month { name: string; days: number }
/** Раз в `every` лет в месяц `month` (1-based) добавляется `extraDays`; кроме кратных `exceptEvery`, если не кратны `unlessEvery`. */
export interface LeapRule { every: number; exceptEvery?: number; unlessEvery?: number; month: number; extraDays: number }
export interface Epoch { name: string; abbr: string; startYear: number; reverse?: boolean }
export interface Season { name: string; month: number; day: number }
export interface Calendar extends Stamped {
  name: string; months: Month[]; weekdays: string[]; leap: LeapRule | null
  epochs: Epoch[]; seasons: Season[]; hoursPerDay: number; minutesPerHour: number
  /** Номер дня в основном календаре, соответствующий дню 0 этого календаря (0 для основного). */
  anchorOffset: number
}
export type Precision = 'year' | 'month' | 'day' | 'time'
export interface FDate { calendarId: Id; year: number; month?: number; day?: number; minutes?: number; precision: Precision }
/** Значение свойства «Дата»: точка или период, с ключами сортировки в шкале основного календаря. */
export interface DateValue { date: FDate; endDate?: FDate; key: number; endKey?: number }

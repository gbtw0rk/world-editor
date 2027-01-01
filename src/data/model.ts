import type { WorldInfo } from '../types'
export type Id = string
export interface Stamped { id: Id; worldId: Id; createdAt: number; updatedAt: number }

export interface WorldRec extends WorldInfo { mainCalendarId: Id; coverMediaId?: Id; typesSeededAt?: number; createdAt: number; updatedAt: number }

export type ItemKind = 'folder' | 'card' | 'document' | 'map' | 'canvas' | 'timeline' | 'tree'
export interface Item extends Stamped {
  kind: ItemKind; parentId: Id | null; title: string
  typeId?: Id; templateId?: Id
  content?: unknown
  props: Record<Id, unknown>
  aliases: string[]; coverMediaId?: Id; coverCrop?: CoverCrop; coverPortrait?: boolean; hiddenFromWiki?: boolean; pinned?: boolean
  sortKey: number; archivedAt?: number
}
export type CoverRatio = 'free' | '3:4' | '4:3' | '1:1'
export interface CoverCrop { ratio: CoverRatio; x: number; y: number; w: number; h: number }
export type BlockKind = 'text' | 'media' | 'map' | 'canvas' | 'timeline' | 'tree' | 'note'
export interface CardBlock { id: Id; kind: BlockKind; title: string; refId?: Id; text?: string }
export interface CardLayout { blocks: CardBlock[] }
export interface ItemData { itemId: Id; data: unknown }

export interface CardType extends Stamped { parentId: Id | null; name: string; icon?: string; color?: string; archivedAt?: number }
export type PropType = 'text' | 'longtext' | 'select' | 'multiselect' | 'number' | 'date' | 'link' | 'links' | 'url' | 'file' | 'color' | 'bool'
export interface PropertyDef extends Stamped { name: string; type: PropType; config: Record<string, unknown>; scope: 'global' | 'type'; ownerTypeId?: Id; archivedAt?: number }
export interface TypeProp { typeId: Id; propertyId: Id; order: number; overrides?: Record<string, unknown> }
export interface TemplateBlock { kind: BlockKind; title: string }
export interface TemplateLayout { blocks: TemplateBlock[] }
export interface Template extends Stamped { typeId: Id; name: string; mode: 'managed' | 'free'; layout: TemplateLayout; isDefault?: boolean; archivedAt?: number }

export interface RelationType extends Stamped {
  name: string; inverseName?: string; directed: boolean
  allowedFrom?: Id[]; allowedTo?: Id[]
  maxFrom?: number; maxTo?: number; validation: 'block' | 'warn'; color?: string
}
export interface Relation extends Stamped { typeId: Id; fromId: Id; toId: Id; note?: string; start?: FDate; end?: FDate; startKey?: number; endKey?: number; props?: Record<Id, unknown> }
export interface Mention { id: Id; worldId: Id; fromId: Id; toId: Id; via?: 'text' | 'prop'; propertyId?: Id }
export interface Tag extends Stamped { name: string; color?: string }
export interface ItemTag { itemId: Id; tagId: Id }
export interface Media extends Stamped { kind: 'image' | 'audio' | 'video' | 'file'; mime: string; size: number; hash: string; blob: Blob; name: string; archivedAt?: number }
export interface Revision { id: Id; itemId: Id; createdAt: number; label?: string; content: unknown }

export interface Month { name: string; days: number }
export interface LeapRule { every: number; exceptEvery?: number; unlessEvery?: number; month: number; extraDays: number }
export interface Epoch { name: string; abbr: string; startYear: number; reverse?: boolean }
export interface Season { name: string; month: number; day: number }
export interface Calendar extends Stamped {
  name: string; months: Month[]; weekdays: string[]; leap: LeapRule | null
  epochs: Epoch[]; seasons: Season[]; hoursPerDay: number; minutesPerHour: number
  anchorOffset: number
}
export type Precision = 'year' | 'month' | 'day' | 'time'
export interface FDate { calendarId: Id; year: number; month?: number; day?: number; minutes?: number; precision: Precision }
export interface DateValue { date: FDate; endDate?: FDate; key: number; endKey?: number }

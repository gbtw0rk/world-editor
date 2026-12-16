import Dexie, { type Table } from 'dexie'
import type { WorldRec, Item, ItemData, CardType, PropertyDef, TypeProp, Template, RelationType, Relation, Mention, Tag, ItemTag, Media, Revision, Calendar } from './model'

export class WorldDB extends Dexie {
  worlds!: Table<WorldRec, string>; items!: Table<Item, string>; itemData!: Table<ItemData, string>
  cardTypes!: Table<CardType, string>; propertyDefs!: Table<PropertyDef, string>; typeProps!: Table<TypeProp, [string, string]>
  templates!: Table<Template, string>; relationTypes!: Table<RelationType, string>; relations!: Table<Relation, string>
  mentions!: Table<Mention, string>; tags!: Table<Tag, string>; itemTags!: Table<ItemTag, [string, string]>
  media!: Table<Media, string>; revisions!: Table<Revision, string>; calendars!: Table<Calendar, string>

  constructor(name = 'world-editor') {
    super(name)
    // Миграции: новые изменения схемы добавлять как version(2), version(3)… с upgrade(), старые не менять.
    this.version(1).stores({
      worlds: 'id, updatedAt',
      items: 'id, worldId, [worldId+parentId], [worldId+kind], typeId, archivedAt',
      itemData: 'itemId',
      cardTypes: 'id, worldId, parentId',
      propertyDefs: 'id, worldId',
      typeProps: '[typeId+propertyId], typeId',
      templates: 'id, typeId',
      relationTypes: 'id, worldId',
      relations: 'id, worldId, typeId, fromId, toId, startKey',
      mentions: 'id, worldId, fromId, toId',
      tags: 'id, worldId',
      itemTags: '[itemId+tagId], itemId, tagId',
      media: 'id, worldId, hash',
      revisions: 'id, itemId',
      calendars: 'id, worldId',
    })
  }
}
export const db = new WorldDB()

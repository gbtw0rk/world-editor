import type { BlockKind } from './model'

export const TOOL_BLOCKS = ['map', 'canvas', 'timeline', 'tree'] as const
export type ToolBlockKind = typeof TOOL_BLOCKS[number]
export const ADDABLE_BLOCKS: BlockKind[] = [...TOOL_BLOCKS, 'note']
export const TOOL_TITLE: Record<ToolBlockKind, string> = { map: 'Новая карта', canvas: 'Новый холст', timeline: 'Новая хронология', tree: 'Новое дерево отношений' }
export const BLOCK_LABEL: Record<BlockKind, string> = { text: 'Текст', media: 'Медиа', map: 'Карта', canvas: 'Холст', timeline: 'Хронология', tree: 'Дерево отношений', note: 'Заметка' }
export const isToolBlock = (k: BlockKind): k is ToolBlockKind => (TOOL_BLOCKS as readonly string[]).includes(k)

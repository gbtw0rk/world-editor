import { describe, it, expect } from 'vitest'
import { applyTheme, isThemeChoice, loadTheme, resolveTheme, saveTheme, THEME_KEY } from './theme'

const store = (initial: Record<string, string> = {}) => {
  const data = { ...initial }
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v }, data }
}
const root = () => {
  const classes = new Set<string>(['dark'])
  return { classes, classList: { remove: (...n: string[]) => n.forEach(x => classes.delete(x)), add: (...n: string[]) => n.forEach(x => classes.add(x)) }, style: { colorScheme: '' } }
}

describe('тема', () => {
  it('выбор «как в системе» следует системе, явный выбор её не слушает', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
  it('выбор сохраняется и читается, мусор и отсутствие дают «как в системе»', () => {
    const s = store()
    expect(loadTheme(s)).toBe('system')
    saveTheme('light', s)
    expect(s.data[THEME_KEY]).toBe('light')
    expect(loadTheme(s)).toBe('light')
    expect(loadTheme(store({ [THEME_KEY]: 'розовая' }))).toBe('system')
    expect(loadTheme({ getItem: () => { throw new Error('нет доступа') } })).toBe('system')
    expect(isThemeChoice('dark')).toBe(true)
    expect(isThemeChoice('x')).toBe(false)
  })
  it('применение меняет класс корня и цветовую схему', () => {
    const r = root()
    expect(applyTheme('light', r, true)).toBe('light')
    expect([...r.classes]).toEqual(['light']); expect(r.style.colorScheme).toBe('light')
    expect(applyTheme('system', r, true)).toBe('dark')
    expect([...r.classes]).toEqual(['dark']); expect(r.style.colorScheme).toBe('dark')
  })
})

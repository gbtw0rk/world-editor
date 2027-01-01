export type ThemeChoice = 'dark' | 'light' | 'system'
export type ThemeName = 'dark' | 'light'

export const THEME_KEY = 'world-editor:theme'
export const THEME_LABEL: Record<ThemeChoice, string> = { dark: 'Тёмная', light: 'Светлая', system: 'Как в системе' }
export const THEME_ORDER: ThemeChoice[] = ['dark', 'light', 'system']

interface RootLike { classList: { remove: (...n: string[]) => void; add: (...n: string[]) => void }; style: { colorScheme: string } }

export const isThemeChoice = (v: unknown): v is ThemeChoice => v === 'dark' || v === 'light' || v === 'system'

export function loadTheme(storage?: Pick<Storage, 'getItem'>): ThemeChoice {
  try {
    const v = (storage ?? localStorage).getItem(THEME_KEY)
    return isThemeChoice(v) ? v : 'system'
  } catch {
    return 'system'
  }
}

export function saveTheme(choice: ThemeChoice, storage?: Pick<Storage, 'setItem'>) {
  try { (storage ?? localStorage).setItem(THEME_KEY, choice) } catch {}
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ThemeName {
  return choice === 'system' ? (prefersDark ? 'dark' : 'light') : choice
}

const systemQuery = () => matchMedia('(prefers-color-scheme: dark)')

export function applyTheme(choice: ThemeChoice, root: RootLike = document.documentElement, prefersDark: boolean = systemQuery().matches): ThemeName {
  const name = resolveTheme(choice, prefersDark)
  root.classList.remove('dark', 'light')
  root.classList.add(name)
  root.style.colorScheme = name
  return name
}

export function watchSystemTheme(onChange: () => void): () => void {
  const q = systemQuery()
  q.addEventListener('change', onChange)
  return () => q.removeEventListener('change', onChange)
}

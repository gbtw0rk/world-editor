import { createRoot } from 'react-dom/client'
import './fonts.css'
import './styles.css'
import { App } from './App'
import { applyTheme, loadTheme, watchSystemTheme } from './theme'

applyTheme(loadTheme())
watchSystemTheme(() => { if (loadTheme() === 'system') applyTheme('system') })
navigator.storage?.persist?.()
createRoot(document.getElementById('root')!).render(<App />)

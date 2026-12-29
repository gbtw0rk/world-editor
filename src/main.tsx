import { createRoot } from 'react-dom/client'
import './fonts.css'
import './styles.css'
import { App } from './App'
navigator.storage?.persist?.()
createRoot(document.getElementById('root')!).render(<App />)

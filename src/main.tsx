import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App'
// Просим браузер не вычищать данные мира при нехватке места
navigator.storage?.persist?.()
createRoot(document.getElementById('root')!).render(<App />)

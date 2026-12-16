import { useState } from 'react'
import type { WorldInfo } from './types'

const GENRES = ['Фэнтези','Научная фантастика','Современность','Ужасы','Исторический','Гримдарк','Тёмное фэнтези','Мифология','Альтернативная история','Антиутопия','Постапокалипсис','Выживание','Вестерн','Киберпанк','Соларпанк','Стимпанк','Уютный','Тёмная академия','Газлайт']
const MOODS = ['Таверна','Лесная чаща','Зимний замок','Портовый город','Пустыня','Подземелье','Далёкие горы','Ночной город']
const PURPOSES = ['Писательство','Создание мира','Планирование кампании TTRPG','Сюжет для игры','Кино и ТВ','Что-то другое']
const STARTS: [string, string, string][] = [['canvas', '⠿', 'Начать с холста'], ['map', '◍', 'Создать карту'], ['world', '▦', 'Заняться созданием мира']]

export function Wizard({ onDone, onCancel }: { onDone: (w: WorldInfo) => void; onCancel: () => void }) {
  const [step, setStep] = useState(0)
  const [genre, setGenre] = useState('')
  const [mood, setMood] = useState('')
  const [purposes, setPurposes] = useState<string[]>([])
  const [name, setName] = useState('')
  const next = () => setStep(s => s + 1)
  const back = () => (step === 0 ? onCancel() : setStep(s => s - 1))
  const finish = (start: string) => onDone({ id: crypto.randomUUID(), name: name.trim(), genre, mood, purposes, start })
  const ok = [!!genre, true, purposes.length > 0, name.trim().length > 0][step]
  const toggle = (p: string) => setPurposes(a => (a.includes(p) ? a.filter(x => x !== p) : [...a, p]))

  const Chips = ({ items, on, pick }: { items: string[]; on: (i: string) => boolean; pick: (i: string) => void }) => (
    <div className="chips">{items.map(i => <button key={i} className={'chip' + (on(i) ? ' on' : '')} aria-pressed={on(i)} onClick={() => pick(i)}>{on(i) ? '✓ ' : ''}{i}</button>)}</div>
  )

  return (
    <div className="stage blurred">
      {step < 4 && (
        <div className="wiz">
          <h2>{['Какой жанр у вашего текущего проекта?', 'Задайте настроение', 'Для чего нужен этот мир?', 'У каждого великого места должно быть имя'][step]}</h2>
          {step === 0 && <Chips items={GENRES} on={i => genre === i} pick={setGenre} />}
          {step === 1 && <Chips items={MOODS} on={i => mood === i} pick={i => setMood(m => (m === i ? '' : i))} />}
          {step === 2 && <Chips items={PURPOSES} on={i => purposes.includes(i)} pick={toggle} />}
          {step === 3 && <input className="bigname" autoFocus maxLength={60} placeholder="Название мира" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && ok && next()} />}
          <div className="nav">
            <button className="ghost" onClick={back}>Назад</button>
            <button className="go" disabled={!ok} onClick={next}>Продолжить</button>
          </div>
        </div>
      )}
      {step === 4 && (
        <div className="wiz">
          <h2>Итак, с чего вы хотите начать?</h2>
          <div className="tiles">{STARTS.map(([k, g, l]) => <button key={k} className="tilebtn" onClick={() => finish(k)}><span className={'tile t-' + k}>{g}</span>{l}</button>)}</div>
        </div>
      )}
    </div>
  )
}

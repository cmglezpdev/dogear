import { useState } from 'react'
import { Pause, Play, Square, Timer } from 'lucide-react'
import type { BookId, ReadingSession } from '../../../shared/contracts'
import { formatDuration } from '../../../shared/format'
import { Button } from '../components/ui/button'
import { clockText, customSeconds, type Plan } from './reducer'
import { useReadingTimer } from './useReadingTimer'
const PRESETS = [15, 25, 30, 45]
interface Props {
  bookId: BookId
  format: 'pdf' | 'epub'
  onSave: (session: ReadingSession) => void
}
export function ReadingTimer({ bookId, format, onSave }: Props) {
  const timer = useReadingTimer(bookId, onSave)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Plan['mode']>('stopwatch')
  const [preset, setPreset] = useState<number | 'custom'>(25)
  const [custom, setCustom] = useState('')
  const customTarget = customSeconds(Number(custom.replace(',', '.')))
  const target = preset === 'custom' ? customTarget : preset * 60
  const { state } = timer
  const begin = (): void => {
    if (mode === 'countdown' && target === null) return
    timer.start(mode === 'countdown' && target !== null ? { mode: 'countdown', targetSeconds: target } : { mode: 'stopwatch' })
    setOpen(false)
  }
  return (
    <section className="reading-timer" data-format={format} data-status={state.status} aria-label="Temporizador de lectura">
      {state.status === 'idle' && (
        <>
          {open && (
            <div className="timer-panel">
              <div className="timer-choices" role="group" aria-label="Tipo de temporizador">
                <button aria-pressed={mode === 'stopwatch'} onClick={() => setMode('stopwatch')}>Cronómetro</button>
                <button aria-pressed={mode === 'countdown'} onClick={() => setMode('countdown')}>Cuenta atrás</button>
              </div>
              {mode === 'countdown' && (
                <>
                  <div className="timer-choices" role="group" aria-label="Duración">
                    {PRESETS.map(minutes => (
                      <button key={minutes} aria-pressed={preset === minutes} onClick={() => setPreset(minutes)}>{minutes} min</button>
                    ))}
                    <button aria-pressed={preset === 'custom'} onClick={() => setPreset('custom')}>Otra</button>
                  </div>
                  {preset === 'custom' && (
                    <label className="timer-custom">
                      Minutos
                      <input aria-label="Minutos de la cuenta atrás" inputMode="decimal" placeholder="20" value={custom} onChange={event => setCustom(event.target.value)} />
                    </label>
                  )}
                </>
              )}
              <Button disabled={mode === 'countdown' && target === null} onClick={begin}>Empezar</Button>
            </div>
          )}
          <button className="timer-chip" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Timer size={15} /> Temporizador
          </button>
        </>
      )}
      {(state.status === 'running' || state.status === 'paused') && (
        <div className="timer-chip timer-active">
          <span role="timer" aria-label="Tiempo de lectura" className="timer-time">{clockText(timer.seconds)}</span>
          <span className="timer-mode">{state.plan.mode === 'countdown' ? 'cuenta atrás' : 'cronómetro'}{state.status === 'paused' ? ' · en pausa' : ''}</span>
          {state.status === 'running'
            ? <Button variant="ghost" size="icon" aria-label="Pausar" onClick={timer.pause}><Pause size={15} /></Button>
            : <Button variant="ghost" size="icon" aria-label="Reanudar" onClick={timer.resume}><Play size={15} /></Button>}
          <Button variant="ghost" size="icon" aria-label="Detener" onClick={timer.stop}><Square size={14} /></Button>
        </div>
      )}
      {state.status === 'finished' && (
        <div className="timer-panel" role="status">
          <strong>Tiempo cumplido</strong>
          <p>Terminó tu cuenta atrás de {formatDuration(state.plan.targetSeconds)}. Puedes parar aquí o seguir leyendo con el cronómetro.</p>
          <div className="timer-finish-actions">
            <Button onClick={timer.keepReading}>Seguir leyendo</Button>
            <Button variant="ghost" onClick={timer.stop}>Cerrar</Button>
          </div>
        </div>
      )}
    </section>
  )
}

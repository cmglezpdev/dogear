import { useCallback, useEffect, useRef, useState } from 'react'
import type { BookId, ReadingSession } from '@shared/contracts'
import {
  displaySeconds,
  idle,
  timerReducer,
  toSession,
  type Plan,
  type TimerEvent,
  type TimerState,
} from './reducer'

export const HEARTBEAT_MS = 15_000

const TICK_MS = 250

type Command = TimerEvent extends infer E
  ? E extends { at: number }
    ? Omit<E, 'at'>
    : never
  : never

// Runs the timer reducer against a clock. While running it saves the session every HEARTBEAT_MS,
// and it saves again when the timer pauses, stops or ends, and when the reader closes.
// A crash therefore loses at most one heartbeat. Saving the same session again changes nothing.
export function useReadingTimer(
  bookId: BookId,
  onSave: (session: ReadingSession) => void,
  now: () => number = Date.now,
) {
  const [state, setState] = useState<TimerState>(idle)

  const [at, setAt] = useState(now)
  const current = useRef(state)
  const save = useRef(onSave)

  save.current = onSave

  const persist = useCallback(
    (from: TimerState, when: number): void => {
      const session = toSession(from, when, bookId)

      if (session) save.current(session)
    },
    [bookId],
  )

  const send = useCallback(
    (command: Command): void => {
      const when = now()
      const event: TimerEvent = { ...command, at: when }
      const previous = current.current
      const next = timerReducer(previous, event)

      setAt(when)

      if (next === previous) return

      current.current = next
      setState(next)

      if (previous.status === 'running' && next.status !== 'running') persist(previous, when)
    },
    [now, persist],
  )

  const running = state.status === 'running'

  // Tick and heartbeat while running
  useEffect(() => {
    if (!running) return

    const tick = setInterval(() => send({ type: 'tick' }), TICK_MS)
    const heartbeat = setInterval(() => persist(current.current, now()), HEARTBEAT_MS)

    return () => {
      clearInterval(tick)
      clearInterval(heartbeat)
    }
  }, [running, send, persist, now])

  // Save when the reader closes
  useEffect(() => {
    const leave = (): void => {
      if (current.current.status === 'running') persist(current.current, now())
    }

    window.addEventListener('pagehide', leave)

    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [persist, now])

  return {
    state,
    seconds: displaySeconds(state, at),
    start: (plan: Plan) => send({ type: 'start', id: crypto.randomUUID(), plan }),
    pause: () => send({ type: 'pause' }),
    resume: () => send({ type: 'resume' }),
    stop: () => send({ type: 'stop' }),
    keepReading: () => send({ type: 'keepReading', id: crypto.randomUUID() }),
  }
}

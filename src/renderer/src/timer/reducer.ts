import type { BookId, ReadingSession } from '@shared/contracts'

// The reading timer as one state machine. Every event carries its own timestamp (`at`, in ms),
// and elapsed time is always computed from timestamps. A throttled background window that wakes
// late therefore still reports the right time, and tests pick the time instead of waiting.
export type Plan = { mode: 'stopwatch' } | { mode: 'countdown'; targetSeconds: number }
export type CountdownPlan = Extract<Plan, { mode: 'countdown' }>

export type TimerState =
  | { status: 'idle' }
  | {
      status: 'running'
      id: string
      plan: Plan
      startedAt: number
      elapsedMs: number
      resumedAt: number
    }
  | { status: 'paused'; id: string; plan: Plan; startedAt: number; elapsedMs: number }
  | { status: 'finished'; id: string; plan: CountdownPlan; startedAt: number; elapsedMs: number }

export type TimerEvent =
  | { type: 'start'; id: string; plan: Plan; at: number }
  | { type: 'pause'; at: number }
  | { type: 'resume'; at: number }
  | { type: 'stop'; at: number }
  | { type: 'discard'; at: number }
  // Time passing with no user action. It ends a countdown that has run out.
  | { type: 'tick'; at: number }
  // After a countdown ends: read on with a stopwatch, which is a new session.
  | { type: 'keepReading'; id: string; at: number }

export const idle: TimerState = { status: 'idle' }

const targetMs = (plan: Plan): number =>
  plan.mode === 'countdown' ? plan.targetSeconds * 1000 : Infinity

// Active time so far. A countdown never reports more than its target.
export function elapsedMs(state: TimerState, at: number): number {
  switch (state.status) {
    case 'idle':
      return 0
    case 'running':
      return Math.min(targetMs(state.plan), state.elapsedMs + Math.max(0, at - state.resumedAt))
    default:
      return state.elapsedMs
  }
}

// What the display shows: a stopwatch counts up, a countdown counts what is left.
export function displaySeconds(state: TimerState, at: number): number {
  if (state.status === 'idle') return 0

  const elapsed = elapsedMs(state, at)

  return state.plan.mode === 'countdown'
    ? Math.ceil((state.plan.targetSeconds * 1000 - elapsed) / 1000)
    : Math.floor(elapsed / 1000)
}

// A running countdown whose time is up is finished, whatever event arrives next.
function settle(state: TimerState, at: number): TimerState {
  if (state.status !== 'running' || state.plan.mode !== 'countdown') return state
  if (elapsedMs(state, at) < targetMs(state.plan)) return state

  return {
    status: 'finished',
    id: state.id,
    plan: state.plan,
    startedAt: state.startedAt,
    elapsedMs: targetMs(state.plan),
  }
}

export function timerReducer(previous: TimerState, event: TimerEvent): TimerState {
  if (event.type === 'start') {
    return previous.status === 'idle'
      ? {
          status: 'running',
          id: event.id,
          plan: event.plan,
          startedAt: event.at,
          elapsedMs: 0,
          resumedAt: event.at,
        }
      : previous
  }

  const state = settle(previous, event.at)

  switch (event.type) {
    case 'pause':
      return state.status === 'running'
        ? {
            status: 'paused',
            id: state.id,
            plan: state.plan,
            startedAt: state.startedAt,
            elapsedMs: elapsedMs(state, event.at),
          }
        : state
    case 'resume':
      return state.status === 'paused'
        ? {
            status: 'running',
            id: state.id,
            plan: state.plan,
            startedAt: state.startedAt,
            elapsedMs: state.elapsedMs,
            resumedAt: event.at,
          }
        : state
    case 'stop':
    case 'discard':
      return idle
    case 'tick':
      return state
    case 'keepReading':
      return state.status === 'finished'
        ? {
            status: 'running',
            id: event.id,
            plan: { mode: 'stopwatch' },
            startedAt: event.at,
            elapsedMs: 0,
            resumedAt: event.at,
          }
        : state
  }
}

// The session to save for this state at this moment, or null when there is nothing to keep yet.
export function toSession(state: TimerState, at: number, bookId: BookId): ReadingSession | null {
  if (state.status === 'idle') return null

  const seconds = Math.floor(elapsedMs(state, at) / 1000)

  if (seconds < 1) return null

  // Clock time since the start, pauses included. Main places the start with it.
  const startedMsAgo = Math.max(seconds * 1000, Math.round(at - state.startedAt))
  const base = { id: state.id, book_id: bookId, seconds, started_ms_ago: startedMsAgo }

  return state.plan.mode === 'countdown'
    ? { ...base, mode: 'countdown', target_seconds: state.plan.targetSeconds }
    : { ...base, mode: 'stopwatch' }
}

// Seconds for a custom countdown typed in minutes, which may be fractional. Null when out of range.
export function customSeconds(minutes: number): number | null {
  const seconds = Math.round(minutes * 60)

  return Number.isFinite(seconds) && seconds >= 3 && seconds <= 10 * 60 * 60 ? seconds : null
}

export function clockText(totalSeconds: number): string {
  const seconds = Math.max(0, totalSeconds)
  const pad = (value: number): string => String(value).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)

  return `${hours ? `${hours}:` : ''}${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`
}

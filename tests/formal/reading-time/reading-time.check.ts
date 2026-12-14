// Exhaustive check of reading-time accounting: every sequence of timer actions a reader can take,
// up to DEPTH steps, run through the real reducer, the real `useReadingTimer` hook and the real
// `ReadingLog` on SQLite. Rules, scope and how to read a failure are in
// .agents/skills/verify-reading-time/SKILL.md. Run it with `pnpm verify:reading-time`.
import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { LibraryDatabase } from '@main/database'
import {
  BookIdSchema,
  ReadingSessionSchema,
  SessionIdSchema,
  type ReadingSession,
} from '@shared/contracts'
import { useReadingTimer } from '@/timer/useReadingTimer'
import type { Plan } from '@/timer/reducer'
import { flush, mount, snapshot } from './fake-react'

// Bounds

const DEPTH = Number(process.env.READING_TIME_DEPTH ?? 7)

// The search keeps one timer alive and steps back after each action. Up to this depth it is
// also run the slow way, from a fresh timer for every sequence, and the two must agree.
const REPLAY_DEPTH = 4

// The product promises that a crash loses at most 15 s. This is the promise, not HEARTBEAT_MS:
// a longer heartbeat in the code must break P4. One more second covers rounding to whole seconds.
const PROMISED_LOSS_MS = 15_000

// Ten seconds before a local midnight, so a 16 s gap moves to the next day.
const START_MS = new Date(2026, 0, 14, 23, 59, 50).getTime()

const PLANS: Plan[] = [
  { mode: 'stopwatch' },
  { mode: 'countdown', targetSeconds: 3 },
  { mode: 'countdown', targetSeconds: 20 },
]

// Each action is something a reader or the machine can do. `late` is a window that was throttled
// or asleep: time passes, and each timer that came due fires once when the window wakes.
type Action =
  | { type: 'start'; plan: Plan }
  | { type: 'pause' | 'resume' | 'stop' | 'discard' | 'keepReading' | 'close' | 'leave' | 'quit' }
  // `timer` is the place in `truths` of the discarded timer.
  | { type: 'undo'; timer: number }
  | { type: 'wait'; ms: number; late?: boolean }

const WAIT_SHORT: Action = { type: 'wait', ms: 300 }
const WAIT_SECOND: Action = { type: 'wait', ms: 1000 }
const WAIT_LONG: Action = { type: 'wait', ms: 16_000 }
const WAKE_LATE: Action = { type: 'wait', ms: 16_000, late: true }

const describePlan = (plan: Plan): string =>
  plan.mode === 'stopwatch' ? 'Stopwatch' : `Countdown of ${plan.targetSeconds} s`

function describe(action: Action): string {
  switch (action.type) {
    case 'start':
      return `choose ${describePlan(action.plan)} and press Start`
    case 'pause':
      return 'press Pause'
    case 'resume':
      return 'press Resume'
    case 'stop':
      return 'press Stop'
    case 'discard':
      return 'press Discard'
    case 'undo':
      return `press Undo for the discarded timer ${action.timer + 1}`
    case 'keepReading':
      return 'press Keep reading'
    case 'close':
      return `press Close on "Time's up"`
    case 'leave':
      return 'leave the reader (Library, or open another book)'
    case 'quit':
      return 'close the app'
    case 'wait':
      return action.late
        ? `the window is throttled or asleep for ${action.ms / 1000} s, then wakes`
        : `${action.ms / 1000} s pass`
  }
}

// What the timer should have counted, kept by the check from the actions alone. It never calls
// the reducer: it is the rule the product states, not a copy of the code.
interface Truth {
  id: string
  plan: Plan
  activeMs: number
  running: boolean
  startedMs: number
  fate: 'kept' | 'discarded' | 'undone'
  // What Undo on the discard toast saves. Null when the toast offers no Undo, or no longer does.
  restore: (() => ReadingSession | null) | null
}

interface Interval {
  period: number
  due: number
  run: () => void
}

// Everything that changes during a sequence, apart from the hook's own state and the database.
let nowMs = START_MS
let nextTimer = 1
let intervals = new Map<number, Interval>()
let pageHide = new Set<() => void>()
let saves: ReadingSession[] = []
let truths: Truth[] = []
let current: Truth | null = null
let gone = false
let rejected: string | null = null
let discardFault: string | null = null
let timer: { result: () => ReturnType<typeof useReadingTimer>; unmount: () => void }

// Virtual time and timers

function advance(ms: number, late: boolean): void {
  const target = nowMs + ms

  if (late) {
    nowMs = target

    for (const [id, interval] of [...intervals]) {
      if (interval.due > target || !intervals.has(id)) continue

      interval.due = target + interval.period
      interval.run()
      flush()
    }

    return
  }

  for (;;) {
    let first: Interval | undefined

    for (const interval of intervals.values())
      if (interval.due <= target && (!first || interval.due < first.due)) first = interval

    if (!first) break

    nowMs = first.due
    first.due += first.period
    first.run()
    flush()
  }

  nowMs = target
}

// The app under check

const bookId = BookIdSchema.parse('a'.repeat(64))
// One stable function, as `Date.now` is in the app: the hook's effects depend on its identity.
const now = (): number => nowMs
const clock = { now: () => new Date(nowMs) }
let library: LibraryDatabase
let sqlite: DatabaseSync
let selectRows: StatementSync
let clearRows: StatementSync

// What main remembers outside SQLite, so a savepoint does not step it back.
const discardedStarts = (): Map<string, Date> =>
  Reflect.get(library.reading, 'discardedStarts') as Map<string, Date>

interface Row {
  id: string
  day: string
  started_at: string
  seconds: number
}

const rows = (): Map<string, Row> =>
  new Map((selectRows.all() as unknown as Row[]).map((row) => [row.id, row]))

// App.saveSession -> preload `saveReadingSession` -> the `reading:session` handler in main.
function onSave(session: ReadingSession): void {
  saves.push(session)

  try {
    library.reading.saveSession(ReadingSessionSchema.parse(session))
  } catch (error) {
    rejected = `main rejected ${JSON.stringify(session)}: ${error instanceof Error ? error.message : String(error)}`
  }
}

// The timer's Stop and Close buttons -> App.completeSession, which saves what `stop` returns.
function stop(): void {
  const stopped = timer.result().stop()

  if (stopped) onSave(stopped.session())
}

// The timer's Discard button -> App.discardSession -> the `reading:discard` handler in main.
function discard(): void {
  const sent = saves.length
  const discarded = timer.result().discard()

  if (saves.length > sent) discardFault = 'Discarding sent the session to main to be saved.'

  if (discarded) library.reading.discardSession(SessionIdSchema.parse(discarded.id))

  if (!current) return

  if (!discarded && current.activeMs >= 1000)
    discardFault = `${current.activeMs / 1000} s were discarded, and no Undo was offered.`

  current.fate = 'discarded'
  current.restore = discarded?.session ?? null
}

// The toast's Undo -> App.completeSession, which saves the session like Complete does.
function undo(truth: Truth): void {
  const session = truth.restore?.()

  if (session) onSave(session)

  truth.fate = 'undone'
  truth.restore = null
}

function reset(): void {
  nowMs = START_MS
  intervals = new Map()
  pageHide = new Set()
  saves = []
  truths = []
  current = null
  gone = false
  rejected = null
  discardFault = null
  clearRows.run()
  discardedStarts().clear()
  timer = mount(() => useReadingTimer(bookId, onSave, now))
}

// Captures the whole world so the search can try one action and come back.
function capture(): () => void {
  const restoreHook = snapshot()

  const saved = {
    nowMs,
    intervals: [...intervals].map(([id, interval]) => [id, { ...interval }] as const),
    pageHide: [...pageHide],
    saves: saves.length,
    truths: truths.map((truth) => ({ ...truth })),
    current: current ? truths.indexOf(current) : -1,
    gone,
    rejected,
    discardFault,
    discardedStarts: [...discardedStarts()],
  }

  sqlite.exec('SAVEPOINT step')

  return () => {
    sqlite.exec('ROLLBACK TO step; RELEASE step')
    restoreHook()
    nowMs = saved.nowMs
    intervals = new Map(saved.intervals.map(([id, interval]) => [id, { ...interval }]))
    pageHide = new Set(saved.pageHide)
    saves.length = saved.saves
    truths = saved.truths.map((truth) => ({ ...truth }))
    current = saved.current < 0 ? null : truths[saved.current]
    gone = saved.gone
    rejected = saved.rejected
    discardFault = saved.discardFault
    discardedStarts().clear()
    for (const [id, start] of saved.discardedStarts) discardedStarts().set(id, start)
  }
}

const status = (): string => (gone ? 'gone' : timer.result().state.status)

function begin(plan: Plan): void {
  const state = timer.result().state

  current = {
    id: state.status === 'idle' ? '' : state.id,
    plan,
    activeMs: 0,
    running: true,
    startedMs: nowMs,
    fate: 'kept',
    restore: null,
  }

  truths.push(current)
}

// The session is over: stopped, closed, or the reader or the app went away.
function end(): void {
  if (current) current.running = false

  current = null
}

function pass(ms: number): void {
  if (!current?.running) return

  current.activeMs += ms

  if (current.plan.mode === 'countdown' && current.activeMs >= current.plan.targetSeconds * 1000) {
    current.activeMs = current.plan.targetSeconds * 1000
    current.running = false
  }
}

function apply(action: Action): void {
  switch (action.type) {
    case 'start':
      timer.result().start(action.plan)
      flush()
      begin(action.plan)
      break
    case 'pause':
      timer.result().pause()
      if (current) current.running = false

      break
    case 'resume':
      timer.result().resume()
      if (current) current.running = true

      break
    case 'stop':
    case 'close':
      stop()
      end()
      break
    case 'discard':
      discard()
      end()
      break
    case 'undo':
      undo(truths[action.timer])
      break
    case 'keepReading':
      timer.result().keepReading()
      flush()
      begin({ mode: 'stopwatch' })
      break
    case 'leave':
      timer.unmount()
      end()
      gone = true
      break
    case 'quit':
      for (const listener of [...pageHide]) listener()
      intervals.clear()
      end()
      for (const truth of truths) truth.restore = null
      gone = true
      break
    case 'wait':
      pass(action.ms)
      advance(action.ms, Boolean(action.late))
      break
  }

  flush()
}

// What ReadingTimer.tsx offers in each status, plus time passing, leaving, and the Undo of every
// discard toast. The toast outlives the reader, and it stays while the pointer is on it.
function options(last: Action | undefined): Action[] {
  const waited = last?.type === 'wait'

  const undos = truths.flatMap((truth, index): Action[] =>
    truth.restore ? [{ type: 'undo', timer: index }] : [],
  )

  switch (status()) {
    case 'idle':
      return [
        ...PLANS.map((plan): Action => ({ type: 'start', plan })),
        ...undos,
        ...(waited ? [] : [WAIT_LONG]),
        { type: 'leave' },
      ]
    case 'running':
      return [
        { type: 'pause' },
        { type: 'stop' },
        { type: 'discard' },
        ...undos,
        WAIT_SHORT,
        WAIT_SECOND,
        WAIT_LONG,
        WAKE_LATE,
        { type: 'leave' },
        { type: 'quit' },
      ]
    case 'paused':
      return [
        { type: 'resume' },
        { type: 'stop' },
        { type: 'discard' },
        ...undos,
        ...(waited ? [] : [WAIT_LONG]),
        { type: 'leave' },
      ]
    case 'finished':
      return [
        { type: 'keepReading' },
        { type: 'close' },
        { type: 'discard' },
        ...undos,
        { type: 'leave' },
      ]
    default:
      return undos.length && !waited ? [...undos, WAIT_LONG] : undos
  }
}

// Rules

const RULES = {
  P1: 'P1 every save the timer sends is accepted by main',
  P2: 'P2 a session never stores more time than was read',
  P3: 'P3 a session that is paused, finished, stopped or left stores all its whole seconds',
  P4: 'P4 a running session is never more than 15 s ahead of what is stored',
  P5: 'P5 a session is stored on the local day it started',
  P6: 'P6 the same saves, repeated and in reverse order, end with the same seconds',
  P7: 'P7 a discarded session is not stored, and Undo stores it in full on the day it started',
} as const

type Rule = keyof typeof RULES

interface Finding {
  steps: Action[]
  detail: string
}

const findings = new Map<Rule, Finding>()
let explored = 0

function report(rule: Rule, steps: Action[], detail: string): void {
  const known = findings.get(rule)

  if (!known || steps.length < known.steps.length) findings.set(rule, { steps: [...steps], detail })
}

const pad = (value: number): string => String(value).padStart(2, '0')

function dayOf(ms: number): string {
  const date = new Date(ms)

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function timeOf(ms: number): string {
  const date = new Date(ms)

  return `${dayOf(ms)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${Math.floor(date.getMilliseconds() / 100)}`
}

function check(steps: Action[]): void {
  if (rejected) report('P1', steps, rejected)
  if (discardFault) report('P7', steps, discardFault)

  const stored = rows()

  for (const truth of truths) {
    const row = stored.get(truth.id)
    const seconds = row?.seconds ?? 0
    const whole = Math.floor(truth.activeMs / 1000)
    const name = `${describePlan(truth.plan)} started ${timeOf(truth.startedMs)}`

    if (truth.fate === 'discarded') {
      if (row) report('P7', steps, `${name}: discarded, but ${seconds} s are stored.`)

      continue
    }

    if (truth.fate === 'undone' && (seconds !== whole || row?.day !== dayOf(truth.startedMs)))
      report(
        'P7',
        steps,
        `${name}: ${whole} s were discarded and undone, ${seconds} s are stored on day ${row?.day ?? 'none'}.`,
      )

    if (seconds > whole)
      report('P2', steps, `${name}: ${whole} s were read, ${seconds} s are stored.`)

    if (!truth.running && seconds !== whole)
      report('P3', steps, `${name}: ${whole} s were read, ${seconds} s are stored.`)

    if (truth.running && truth.activeMs - seconds * 1000 >= PROMISED_LOSS_MS + 1000)
      report(
        'P4',
        steps,
        `${name}: ${truth.activeMs / 1000} s were read, ${seconds} s are stored. A crash now loses the difference.`,
      )

    if (row && row.day !== dayOf(truth.startedMs))
      report('P5', steps, `${name}: stored on day ${row.day}.`)
  }

  for (const id of stored.keys())
    if (!truths.some((truth) => truth.id === id))
      report('P2', steps, `Session ${id} is stored, but no timer with that id ever ran.`)
}

// P6: replay what was sent, each save twice and last first, and compare the stored seconds.
function checkReorder(steps: Action[]): void {
  if (saves.length < 2) return

  const inOrder = rows()
  const discarded = new Set(truths.flatMap(({ id, fate }) => (fate === 'discarded' ? [id] : [])))

  sqlite.exec('SAVEPOINT reorder')
  clearRows.run()

  for (const session of [...saves].reverse())
    for (let copy = 0; copy < 2; copy++)
      library.reading.saveSession(ReadingSessionSchema.parse(session))

  for (const [id, row] of rows())
    if (!discarded.has(id) && row.seconds !== inOrder.get(id)?.seconds)
      report(
        'P6',
        steps,
        `Session ${id}: ${inOrder.get(id)?.seconds} s in order, ${row.seconds} s when the saves repeat in reverse.`,
      )

  sqlite.exec('ROLLBACK TO reorder; RELEASE reorder')
}

// The state after a sequence, with the random session ids replaced by their order.
function fingerprint(): string {
  const order = new Map(truths.map((truth, index) => [truth.id, index]))
  const state = gone ? null : timer.result().state

  return JSON.stringify({
    nowMs,
    gone,
    state: state && 'id' in state ? { ...state, id: order.get(state.id) } : state,
    shown: gone ? null : timer.result().seconds,
    intervals: [...intervals.values()].map((interval) => [interval.period, interval.due]).sort(),
    discardFault,
    truths: truths.map((truth) => ({
      ...truth,
      id: order.get(truth.id),
      restore: truth.restore && { ...truth.restore(), id: order.get(truth.id) },
    })),
    rows: [...rows().values()]
      .map((row) => [order.get(row.id), row.day, row.started_at, row.seconds])
      .sort(),
    saves: saves.map((session) => ({ ...session, id: order.get(session.id) })),
  })
}

const fingerprints = new Map<string, string>()

function explore(steps: Action[]): void {
  explored++

  if (steps.length <= REPLAY_DEPTH) fingerprints.set(JSON.stringify(steps), fingerprint())

  const next = steps.length === DEPTH ? [] : options(steps.at(-1))

  if (!next.length) return checkReorder(steps)

  for (const action of next) {
    const restore = capture()
    const path = [...steps, action]

    apply(action)
    check(path)
    explore(path)
    restore()
  }
}

// The same search, from a fresh timer for every sequence.
function replay(steps: Action[], seen: Map<string, string>): void {
  reset()
  for (const action of steps) apply(action)

  seen.set(JSON.stringify(steps), fingerprint())

  const next = steps.length === REPLAY_DEPTH ? [] : options(steps.at(-1))

  if (!gone) timer.unmount()

  for (const action of next) replay([...steps, action], seen)
}

function story(rule: Rule): string {
  const finding = findings.get(rule)

  if (!finding) return ''

  let at = START_MS

  const lines = finding.steps.map((action, index) => {
    const line = `${index + 1}. ${timeOf(at).slice(11)}  ${describe(action)}`

    if (action.type === 'wait') at += action.ms

    return line
  })

  return `${RULES[rule]}\nBroken after these steps (clock starts ${timeOf(START_MS)}):\n${lines.join('\n')}\n=> ${finding.detail}`
}

beforeAll(() => {
  vi.stubGlobal('setInterval', (run: () => void, period: number): number => {
    const id = nextTimer++

    intervals.set(id, { period, due: nowMs + period, run })

    return id
  })

  vi.stubGlobal('clearInterval', (id: number): void => void intervals.delete(id))

  vi.stubGlobal('window', {
    addEventListener: (_type: string, listener: () => void) => pageHide.add(listener),
    removeEventListener: (_type: string, listener: () => void) => pageHide.delete(listener),
  })

  library = new LibraryDatabase(':memory:', clock)
  sqlite = Reflect.get(library, 'db') as DatabaseSync
  selectRows = sqlite.prepare('SELECT id, day, started_at, seconds FROM reading_sessions')
  clearRows = sqlite.prepare('DELETE FROM reading_sessions')

  library.insert({
    id: bookId,
    format: 'pdf',
    title: 'Un paseo entre páginas',
    author: null,
    file_name: 'walk.pdf',
    added_at: clock.now().toISOString(),
    last_opened_at: null,
    locator: null,
    progress: 0,
    total_pages: 8,
  })

  reset()
  explore([])
  console.log(`reading-time: ${explored} action sequences of up to ${DEPTH} steps explored.`)
}, 600_000)

afterAll(() => {
  library.close()
  vi.unstubAllGlobals()
})

test('the search agrees with running each sequence from a fresh timer', () => {
  const seen = new Map<string, string>()

  replay([], seen)
  expect(seen.size).toBeGreaterThan(100)
  expect(Object.fromEntries(fingerprints)).toEqual(Object.fromEntries(seen))
})

for (const rule of Object.keys(RULES) as Rule[])
  test(RULES[rule], () => {
    expect(explored).toBeGreaterThan(1000)
    expect(story(rule)).toBe('')
  })

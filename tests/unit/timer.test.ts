import { expect, test } from 'vitest'
import { randomUUID } from 'node:crypto'
import { BookIdSchema, ReadingSessionSchema } from '@shared/contracts'
import {
  clockText,
  customSeconds,
  displaySeconds,
  elapsedMs,
  idle,
  timerReducer,
  toSession,
  type Plan,
  type TimerEvent,
  type TimerState,
} from '@/timer/reducer'

const book = BookIdSchema.parse('a'.repeat(64))
const stopwatch: Plan = { mode: 'stopwatch' }
const countdown = (targetSeconds: number): Plan => ({ mode: 'countdown', targetSeconds })

const run = (events: TimerEvent[], from: TimerState = idle): TimerState =>
  events.reduce(timerReducer, from)

const start = (plan: Plan, at = 0, id = 'one'): TimerEvent => ({ type: 'start', id, plan, at })

test('a stopwatch counts the time between timestamps, not the number of ticks', () => {
  const running = run([start(stopwatch, 1000)])

  expect(running).toMatchObject({ status: 'running', id: 'one', plan: stopwatch })
  expect(elapsedMs(running, 6500)).toBe(5500)
  expect(displaySeconds(running, 6500)).toBe(5)

  // A background window that wakes once, ten minutes later, still reports ten minutes.
  expect(elapsedMs(timerReducer(running, { type: 'tick', at: 601_000 }), 601_000)).toBe(600_000)
  expect(timerReducer(running, { type: 'tick', at: 1500 })).toBe(running)
})

test('pausing freezes the time and the pause itself is not counted', () => {
  const state = run([start(stopwatch, 0), { type: 'pause', at: 4000 }])

  expect(state).toEqual({
    status: 'paused',
    id: 'one',
    plan: stopwatch,
    startedAt: 0,
    elapsedMs: 4000,
  })

  expect(elapsedMs(state, 999_999)).toBe(4000)

  const resumed = timerReducer(state, { type: 'resume', at: 100_000 })

  expect(resumed.status).toBe('running')
  expect(elapsedMs(resumed, 103_000)).toBe(7000)

  expect(run([{ type: 'pause', at: 103_000 }], resumed)).toMatchObject({
    status: 'paused',
    elapsedMs: 7000,
  })
})

test('events that make no sense in a state leave it unchanged', () => {
  const running = run([start(stopwatch)])
  const paused = run([{ type: 'pause', at: 10 }], running)
  const finished = run([start(countdown(5)), { type: 'tick', at: 5000 }])

  for (const event of [
    { type: 'pause', at: 1 },
    { type: 'resume', at: 1 },
    { type: 'tick', at: 1 },
    { type: 'keepReading', id: 'x', at: 1 },
  ] as const)
    expect(timerReducer(idle, event)).toBe(idle)

  expect(timerReducer(running, { type: 'resume', at: 20 })).toBe(running)
  expect(timerReducer(running, start(countdown(5), 20, 'two'))).toBe(running)
  expect(timerReducer(running, { type: 'keepReading', id: 'x', at: 20 })).toBe(running)

  expect(timerReducer(paused, { type: 'pause', at: 20 })).toBe(paused)
  expect(timerReducer(paused, start(stopwatch, 20, 'two'))).toBe(paused)
  expect(timerReducer(paused, { type: 'keepReading', id: 'x', at: 20 })).toBe(paused)

  expect(timerReducer(finished, { type: 'pause', at: 6000 })).toBe(finished)
  expect(timerReducer(finished, { type: 'resume', at: 6000 })).toBe(finished)
  expect(timerReducer(finished, start(stopwatch, 6000, 'two'))).toBe(finished)
})

test('stop and discard return to idle from running, paused and finished', () => {
  for (const type of ['stop', 'discard'] as const) {
    expect(run([start(stopwatch), { type, at: 5 }])).toBe(idle)
    expect(run([start(stopwatch), { type: 'pause', at: 5 }, { type, at: 6 }])).toBe(idle)

    expect(run([start(countdown(1)), { type: 'tick', at: 1000 }, { type, at: 1001 }])).toBe(idle)

    expect(timerReducer(idle, { type, at: 1 })).toBe(idle)
  }
})

test('a countdown shows what is left and finishes by itself at its target', () => {
  const running = run([start(countdown(25 * 60), 0)])

  expect(displaySeconds(running, 0)).toBe(1500)
  expect(displaySeconds(running, 1)).toBe(1500)
  expect(displaySeconds(running, 1000)).toBe(1499)
  expect(displaySeconds(running, 1001)).toBe(1499)
  expect(displaySeconds(running, 2000)).toBe(1498)
  expect(displaySeconds(running, 1_499_999)).toBe(1)
  expect(timerReducer(running, { type: 'tick', at: 1_499_999 }).status).toBe('running')

  const finished = timerReducer(running, { type: 'tick', at: 1_500_000 })

  expect(finished).toEqual({
    status: 'finished',
    id: 'one',
    plan: countdown(1500),
    startedAt: 0,
    elapsedMs: 1_500_000,
  })

  expect(displaySeconds(finished, 9_999_999)).toBe(0)
  expect(elapsedMs(finished, 9_999_999)).toBe(1_500_000)
})

test('a countdown that ran out while the window slept is finished, not paused or stopped late', () => {
  const running = run([start(countdown(60), 0)])

  expect(timerReducer(running, { type: 'pause', at: 600_000 })).toEqual({
    status: 'finished',
    id: 'one',
    plan: countdown(60),
    startedAt: 0,
    elapsedMs: 60_000,
  })

  expect(elapsedMs(running, 600_000)).toBe(60_000)
  const paused = run([{ type: 'pause', at: 30_000 }], running)
  const resumed = timerReducer(paused, { type: 'resume', at: 100_000 })

  expect(elapsedMs(resumed, 129_999)).toBe(59_999)
  expect(timerReducer(resumed, { type: 'tick', at: 130_000 }).status).toBe('finished')
})

test('after a countdown ends the reader can keep going as a new stopwatch session', () => {
  const finished = run([start(countdown(3), 0), { type: 'tick', at: 3000 }])
  const keeping = timerReducer(finished, { type: 'keepReading', id: 'two', at: 8000 })

  expect(keeping).toEqual({
    status: 'running',
    id: 'two',
    plan: stopwatch,
    startedAt: 8000,
    elapsedMs: 0,
    resumedAt: 8000,
  })

  expect(elapsedMs(keeping, 12_000)).toBe(4000)
})

test('the session to save matches the schema, is capped at the target, and is empty before the first second', () => {
  const id = randomUUID()
  const running = run([start(stopwatch, 0, id)])

  expect(toSession(idle, 10_000, book)).toBeNull()
  expect(toSession(running, 999, book)).toBeNull()

  expect(toSession(running, 90_900, book)).toEqual({
    id,
    book_id: book,
    mode: 'stopwatch',
    seconds: 90,
    started_ms_ago: 90_900,
  })

  const timed = run([start(countdown(60), 0, id)])

  expect(toSession(timed, 20_000, book)).toEqual({
    id,
    book_id: book,
    mode: 'countdown',
    target_seconds: 60,
    seconds: 20,
    started_ms_ago: 20_000,
  })

  expect(toSession(timed, 500_000, book)).toMatchObject({
    seconds: 60,
    target_seconds: 60,
    started_ms_ago: 500_000,
  })

  // A pause is not read, but it is part of the time since the start.
  const resumed = run(
    [
      { type: 'pause', at: 500 },
      { type: 'resume', at: 3_600_500 },
    ],
    running,
  )

  expect(toSession(resumed, 3_602_000, book)).toMatchObject({
    seconds: 2,
    started_ms_ago: 3_602_000,
  })

  for (const state of [running, timed, run([{ type: 'pause', at: 5000 }], timed)])
    expect(ReadingSessionSchema.safeParse(toSession(state, 5000, book)).success).toBe(true)
})

test('custom countdowns accept fractional minutes within bounds, and the clock text pads', () => {
  expect([0.05, 0.5, 1, 25, 600].map(customSeconds)).toEqual([3, 30, 60, 1500, 36000])

  expect([0, 0.04, 601, -3, Number.NaN, Infinity].map(customSeconds)).toEqual([
    null,
    null,
    null,
    null,
    null,
    null,
  ])

  expect([0, 7, 65, 3599, 3600, 3725].map(clockText)).toEqual([
    '00:00',
    '00:07',
    '01:05',
    '59:59',
    '1:00:00',
    '1:02:05',
  ])
})

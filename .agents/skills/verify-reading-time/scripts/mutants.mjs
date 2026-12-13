#!/usr/bin/env node
// Shows that each reading-time rule can fail. For each broken variant below it edits the real
// source file, runs `pnpm verify:reading-time`, and puts the file back. Usage is in ../SKILL.md.
//
// A variant whose `find` text is no longer in the file means the covered code changed: update
// the variant, and look at the skill's coverage record again.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const reducer = 'src/renderer/src/timer/reducer.ts'
const hook = 'src/renderer/src/timer/useReadingTimer.ts'
const reading = 'src/main/reading.ts'

const MUTANTS = [
  {
    name: 'a countdown is no longer capped at its target',
    file: reducer,
    find: 'return Math.min(targetMs(state.plan), state.elapsedMs + Math.max(0, at - state.resumedAt))',
    replace: 'return state.elapsedMs + Math.max(0, at - state.resumedAt)',
    rules: ['P1', 'P2'],
  },
  {
    name: 'resuming counts one second that was not read',
    file: reducer,
    find: 'elapsedMs: state.elapsedMs,\n            resumedAt: event.at,',
    replace: 'elapsedMs: state.elapsedMs,\n            resumedAt: event.at - 1000,',
    rules: ['P2'],
  },
  {
    name: 'pausing forgets the time since the last resume',
    file: reducer,
    find: 'elapsedMs: elapsedMs(state, event.at),',
    replace: 'elapsedMs: state.elapsedMs,',
    rules: ['P3'],
  },
  {
    name: 'the timer does not save when it stops running',
    file: hook,
    find: "if (previous.status === 'running' && next.status !== 'running' && next.status !== 'idle')\n        persist(previous, when)",
    replace: '',
    rules: ['P3'],
  },
  {
    name: 'leaving the reader does not save a running timer',
    file: hook,
    find: "if (current.current.status === 'running') persist(current.current, now())",
    replace: '',
    rules: ['P3'],
  },
  {
    name: 'the heartbeat does not save',
    file: hook,
    find: 'const heartbeat = setInterval(() => persist(current.current, now()), HEARTBEAT_MS)',
    replace: 'const heartbeat = setInterval(() => undefined, HEARTBEAT_MS)',
    rules: ['P4'],
  },
  {
    name: 'main places the start by the seconds read, not by the time since the start',
    file: reading,
    find: 'new Date(this.clock.now().getTime() - input.started_ms_ago)',
    replace: 'new Date(this.clock.now().getTime() - input.seconds * 1000)',
    rules: ['P5'],
  },
  {
    name: 'a late save overwrites a larger stored time',
    file: reading,
    find: 'ON CONFLICT(id) DO UPDATE SET seconds = MAX(seconds, excluded.seconds)',
    replace: 'ON CONFLICT(id) DO UPDATE SET seconds = excluded.seconds',
    rules: ['P6'],
  },
  {
    name: 'discarding still saves the session',
    file: hook,
    find: " && next.status !== 'idle'",
    replace: '',
    rules: ['P7'],
  },
  {
    name: 'undo counts the time after the discard',
    file: hook,
    find: "const frozen = timerReducer(previous, { type: 'pause', at: when })",
    replace: 'const frozen = previous',
    rules: ['P7'],
  },
  {
    name: 'undo places the start as if the session were saved at the discard',
    file: hook,
    find: 'session: () => toSession(frozen, now(), bookId) ?? session',
    replace: 'session: () => session',
    rules: ['P7'],
  },
  {
    name: 'main does not delete a discarded session',
    file: reading,
    find: "'DELETE FROM reading_sessions WHERE id = ? RETURNING started_at'",
    replace: "'SELECT started_at FROM reading_sessions WHERE id = ?'",
    rules: ['P7'],
  },
]

const scratch = mkdtempSync(join(tmpdir(), 'reading-time-mutants-'))

// Runs the check and returns the ids of the rules that failed, such as ['P5'].
function failedRules() {
  const output = join(scratch, 'result.json')

  rmSync(output, { force: true })

  try {
    execFileSync('pnpm', ['verify:reading-time', '--reporter=json', `--outputFile=${output}`], {
      cwd: root,
      stdio: 'ignore',
      env: { ...process.env, READING_TIME_DEPTH: '6' },
    })
  } catch {
    /* A failed rule exits 1. The report says which. */
  }

  const report = JSON.parse(readFileSync(output, 'utf8'))
  const tests = report.testResults.flatMap((file) => file.assertionResults)

  if (!tests.length) throw new Error('The check did not run. Run `pnpm verify:reading-time`.')

  return tests
    .filter((test) => test.status !== 'passed')
    .map((test) => /^P\d+/.exec(test.title)?.[0] ?? test.title)
}

let restore = () => undefined

process.on('SIGINT', () => {
  restore()
  process.exit(130)
})

let problems = 0

try {
  const baseline = failedRules()

  console.log(
    `unchanged code: ${baseline.length ? `fails ${baseline.join(', ')}` : 'all rules hold'}`,
  )

  for (const mutant of MUTANTS) {
    const path = join(root, mutant.file)
    const original = readFileSync(path, 'utf8')

    if (original.split(mutant.find).length !== 2) {
      console.log(`STALE   ${mutant.name}: its text is not in ${mutant.file} exactly once.`)
      problems++
      continue
    }

    restore = () => writeFileSync(path, original)

    let failed

    try {
      writeFileSync(path, original.replace(mutant.find, mutant.replace))
      failed = failedRules()
    } finally {
      restore()
      restore = () => undefined
    }

    const caught = mutant.rules.filter((rule) => failed.includes(rule) && !baseline.includes(rule))

    if (caught.length) console.log(`caught  ${mutant.name}: breaks ${caught.join(', ')}`)
    else {
      console.log(
        `MISSED  ${mutant.name}: expected ${mutant.rules.join(' or ')} to fail, got ${failed.join(', ') || 'none'}.`,
      )

      problems++
    }
  }
} finally {
  restore()
  rmSync(scratch, { recursive: true, force: true })
}

console.log(
  problems ? `${problems} variant(s) not caught or stale.` : 'Every broken variant was caught.',
)

process.exit(problems ? 1 : 0)

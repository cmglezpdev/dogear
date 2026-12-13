---
name: verify-reading-time
description: "Check Dogear's reading-time accounting against its rules: every sequence of timer actions (start, pause, resume, stop, discard, undo, countdown end, leave, quit, sleep) run through the real timer reducer, the real useReadingTimer hook and the real ReadingLog.saveSession and discardSession. Use when a change touches src/renderer/src/timer/, ReadingLog.saveSession or discardSession in src/main/reading.ts, ReadingSessionSchema, the reading_sessions table, or how sessions reach main, and when a reading time, a session's day or a saved session looks wrong."
---

# Verify reading time

The reading timer promises that the time a reader spends is saved once, in full, and on the right day, unless the reader discards it. Unit tests check the sequences someone wrote down. This check runs every sequence of timer actions up to a bound and compares what SQLite stores with what was really read.

It is a bounded exhaustive search, written in TypeScript and run by Vitest. No proof tool runs on this code, and the question is about the order of events, so the search drives the real code instead of a model of it.

## Run it

```sh
pnpm verify:reading-time
```

It takes about 20 seconds and explores 195,578 action sequences of up to 7 steps. `READING_TIME_DEPTH=8 pnpm verify:reading-time` explores 1,117,351 in one to two minutes. Add `--reporter=verbose --silent=false` to print the number explored. Run the deeper one before you report that a change to the covered code is safe.

Expected result: 8 tests, all pass.

## The rules

Each rule is one test. "Read" means time the timer was running, by the clock.

| Rule | What must hold | Harm when it breaks |
| --- | --- | --- |
| P1 | Main accepts every save the timer sends. | The reader sees `Could not save your reading time.` and that time is not stored. |
| P2 | A session never stores more seconds than were read, and no session is stored that no timer ran. | Statistics and the library card show reading that did not happen. |
| P3 | A session that is paused, finished, stopped or left stores all its whole seconds. | Reading time disappears from the totals, the heatmap and the streak. |
| P4 | A running session is never more than 15 s ahead of what is stored. | A crash loses more than the 15 s the product promises. |
| P5 | A session is stored on the local day it started. | Time lands on the wrong day in the heatmap and can make or break a streak. |
| P6 | The same saves, each sent twice and in reverse order, end with the same seconds. | A repeated or late save shrinks a stored session. |
| P7 | A discarded session is not stored. Once it is undone, it is stored in full on its real day. | Time the reader threw away still counts, or `Undo` loses time or adds time that was not read. |

P2 to P6 leave out a session while it is discarded, and cover it again once it is undone. P7 also fails when discarding sends a save, or when at least 1 s is discarded and no `Undo` is offered.

An eighth test, `the search agrees with running each sequence from a fresh timer`, guards the check itself. See "A failure that is not a product bug".

## Finding this check made

At commit `f3230fc`, `P5` failed. `ReadingLog.saveSession` worked out a session's start as the time of its first save minus the seconds saved so far, which is wrong whenever the first save comes later than the seconds explain. Two sequences showed it:

1. A countdown ends while the window is asleep or throttled past midnight. The session was stored on the next day.
2. A timer is paused within its first second, so nothing is saved, and resumed after midnight. The session was stored on the next day.

The fix: `toSession` sends `started_ms_ago`, the clock time since the timer started with pauses included, and `saveSession` subtracts it from main's clock. If `P5` fails again, compare the counterexample with these two.

## Does your change touch the verified code?

This is the coverage record. The check executes these, unmodified:

| File | What is covered |
| --- | --- |
| `src/renderer/src/timer/reducer.ts` | `timerReducer`, `settle`, `elapsedMs`, `displaySeconds`, `toSession` |
| `src/renderer/src/timer/useReadingTimer.ts` | the whole hook: `send`, `persist`, the tick and heartbeat effect, the `pagehide` and unmount effect, `stop` and `discard`, and the `session()` they return |
| `src/main/reading.ts` | `ReadingLog.saveSession`, `ReadingLog.discardSession` |
| `src/shared/contracts.ts` | `ReadingSessionSchema`, including `started_ms_ago` and its rule against more reading than time passed, and `SessionIdSchema` |
| `src/main/database.ts` | migration 3's `reading_sessions` table and its CHECK, through `LibraryDatabase` |
| `src/main/clock.ts` | `localDay` |

The check copies these by hand. It does not execute them, so a change here needs the same change in `tests/formal/reading-time/reading-time.check.ts`:

| File | What is copied | Where in the check |
| --- | --- | --- |
| `src/renderer/src/timer/ReadingTimer.tsx` | which buttons each status shows, and which shortcut actions it accepts (`accepted`) | `options()` |
| `src/renderer/src/App.tsx`, `src/preload/index.ts`, `src/main/index.ts` | `saveSession` to `saveReadingSession` to the `reading:session` handler, which parses with `ReadingSessionSchema` and calls `saveSession`. Leaving the reader unmounts the timer. `Stop` and `Close` save through `completeSession`, because the hook does not save a stopped session. | `onSave()`, `stop()`, the `leave` action |
| the same three files | `discardSession` to `discardReadingSession` to the `reading:discard` handler, which parses with `SessionIdSchema` and calls `discardSession`. `Undo` saves the discarded `session()`, also after the reader is left. | `discard()`, `undo()`, `options()` |

Sync commit: `43f2fd214d5099fbd736825786911ca4171d5e8a`. The check described all of the above at that commit, which is on `main`. Between the commit that fixed the wrong-day finding (`6ec6c46` on `main`) and this one, the covered code changed only in its error messages, in the timer's layout and labels, and in migrations 4 to 6, which do not touch `reading_sessions`. See what changed since:

```sh
git diff --stat 43f2fd214d5099fbd736825786911ca4171d5e8a -- src/renderer/src/timer src/main/reading.ts src/main/database.ts src/main/clock.ts src/main/index.ts src/preload/index.ts src/shared/contracts.ts src/renderer/src/App.tsx
```

If that prints nothing, the check is in step. If it prints files, read the diff against the two tables, update the check where a hand copy changed, run the check and the broken variants, and only then replace the sync commit in this file with the new commit. Never move it forward without doing that.

## Read a failure

A failing rule prints the shortest sequence that breaks it, in the reader's words:

```
P4 a running session is never more than 15 s ahead of what is stored
Broken after these steps (clock starts 2026-01-14 23:59:50.0):
1. 23:59:50.0  choose Stopwatch and press Start
2. 23:59:50.0  16 s pass
=> Stopwatch started 2026-01-14 23:59:50.0: 16 s were read, 0 s are stored. A crash now loses the difference.
```

The time on each line is when the step begins. Button names are the ones in the app.

Decide what it is before you change anything:

- **A real bug.** The steps are ones a reader can take, and the last line contradicts the rule. Confirm it in the running app with the `verify-dogear` skill (`dg launch --now 2026-01-14T23:59:50`, the timer recipe, `dg db "SELECT day, started_at, seconds FROM reading_sessions"`), or as a unit test in `tests/unit/`. Then fix the product code. Do not weaken the rule, and do not remove the action that exposes it.
- **An intended change to the product.** The rule itself changed, for example a new promised loss bound. Change the rule in the check and its row in this file in the same change, and say so in your report.
- **The check is out of step.** A step is something the app no longer offers, or a hand copy no longer matches the code. Update `options()` or `onSave()` to match the code, then rerun.

## A failure that is not a product bug

`the search agrees with running each sequence from a fresh timer` fails when the search's shortcut is broken. The search keeps one timer alive and steps back after each action with `snapshot()` in `fake-react.ts`, a SQLite savepoint and a copy of `ReadingLog.discardedStarts`, the one thing `ReadingLog` remembers outside SQLite. Up to 4 steps it also runs every sequence from a fresh timer and compares the two. A mismatch means the hook or `ReadingLog` now uses state that the search does not restore, or a React hook that `fake-react.ts` does not provide (it has `useState`, `useRef`, `useCallback` and `useEffect`). Fix the stand-in. The rule results are not to be trusted until this test passes.

`explored` must stay above 1000. A much smaller number than 195,578 means `options()` stopped offering actions.

## Show that the rules can still fail

```sh
node .agents/skills/verify-reading-time/scripts/mutants.mjs
```

This takes about a minute. For each of twelve broken variants it edits the real source file, runs the check, and restores the file. Each line must say `caught`:

| Broken variant | File | Rule that must fail |
| --- | --- | --- |
| A countdown is no longer capped at its target | `reducer.ts` | P1 or P2 |
| Resuming counts one second that was not read | `reducer.ts` | P2 |
| Pausing forgets the time since the last resume | `reducer.ts` | P3 |
| The timer does not save when it stops running | `useReadingTimer.ts` | P3 |
| Leaving the reader does not save a running timer | `useReadingTimer.ts` | P3 |
| The heartbeat does not save | `useReadingTimer.ts` | P4 |
| Main places the start by the seconds read, not by the time since the start | `reading.ts` | P5 |
| A late save overwrites a larger stored time | `reading.ts` | P6 |
| Discarding still saves the session | `useReadingTimer.ts` | P7 |
| Undo counts the time after the discard | `useReadingTimer.ts` | P7 |
| Undo places the start as if the session were saved at the discard | `useReadingTimer.ts` | P7 |
| Main does not delete a discarded session | `reading.ts` | P7 |

- `MISSED` means the check no longer guards that rule. Fix the check before you trust a pass.
- `STALE` means the line the variant edits is gone, so the covered code changed. Update the variant in `mutants.mjs` to break the new code the same way.

Run it after any change to the check, and after `git status` shows the three source files as you expect: an interrupted run restores the file, and `git diff src` shows it if anything was left.

## Scope

Verified: every sequence of up to 7 actions (8 with the deeper run) from this set, on one book, with one timer on screen.

- `Start` with `Stopwatch`, a 3 s countdown or a 20 s countdown
- `Pause`, `Resume`, `Stop`, `Discard`, `Keep reading`, `Close`
- `Undo` for each discarded session, at any later moment until the app closes, also after leaving the reader
- leaving the reader, closing the app
- 0.3 s, 1 s or 16 s passing, and 16 s passing with the window throttled or asleep, so its timers fire late
- a clock that starts 10 s before a local midnight

Assumed, not checked:

- Saves reach main in the order they were sent, and none is lost in transit or fails in main. `Retry` on a failed save of a stopped or undone session sends `session()` again, as `Undo` does. P6 covers repeats and reordering in main only. A save that arrived after its own discard would store the session again.
- The stand-in for React behaves like React for this hook. Real React batches renders differently.
- Time read is clock time while the timer runs. A stopwatch left running through a night of sleep counts the night, by design.

Not covered:

- Sequences longer than the bound, other countdown lengths, and gaps other than the four above.
- Sessions longer than 24 hours, which `ReadingSessionSchema` rejects.
- A crash, except as the P4 bound. The bound holds at every moment the check observes, which excludes the time a window spends throttled or asleep.
- Page visits, streaks, totals and the heatmap. They read these sessions but are computed elsewhere (`src/shared/stats.ts`, `ReadingLog.stats`).
- A save that reaches main late enough to cross midnight. `tests/unit/reading.test.ts` covers it for `Undo`, where `ReadingLog` keeps the stored start.
- The timer's display and messages, and two books or two windows at once.

## Files

- `tests/formal/reading-time/reading-time.check.ts` is the search and the rules.
- `tests/formal/reading-time/fake-react.ts` is the stand-in for React.
- `tests/formal/reading-time/vitest.config.ts` points `react` at the stand-in. `pnpm test` does not run this folder.
- `.agents/skills/verify-reading-time/scripts/mutants.mjs` is the broken-variant runner.

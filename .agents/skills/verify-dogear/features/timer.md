# Reading timer

A control in the bottom-left corner of the reader times the open book. The stopwatch counts up. The countdown counts down from a preset or a custom number of minutes, stops itself without a sound, and offers to keep reading on a stopwatch. Time is saved as reading sessions, and a time the reader does not want can be discarded.

## Sub-features

- `timer-stopwatch` starts, pauses, resumes and stops a stopwatch.
- `timer-countdown` runs a countdown of 15, 25, 30 or 45 minutes, or a custom duration.
- `timer-finish` shows `Time's up` when a countdown ends, with `Keep reading`.
- `timer-save` saves the session on pause, on stop, on leaving the reader, on quit, and about every 15 s while running.
- `timer-saved-message` confirms a completed time with a message.
- `timer-discard` deletes the time of the current session, with `Undo` for 10 s.
- `timer-keys` starts, pauses, resumes and completes the timer from the keyboard, also with the focus inside EPUB text, and not while typing.
- `timer-card` shows the book's total time on its library card.

## How to get to it (user POV)

- Open any book and choose the timer icon (`Timer`) in the bottom-left corner.
- Pick `Stopwatch` or `Countdown`, a duration for the countdown, then `Start`.
- While it runs, a dot and the clock show. While it is paused, a pause icon replaces the dot and the colours invert. Point at it to reveal `Pause` (or `Resume`), `Stop` and `Discard`.
- Press `⌥S` to start or resume, `⌥P` to pause and `⌥C` to complete (`Alt+S`, `Alt+P` and `Alt+C` on Windows and Linux). `Discard` has no shortcut until the reader sets one. The tooltips and the `Start` button show the current keys, which [Settings](./settings.md) changes.

## Driving it with control-dogear

Preconditions:

- The session was launched with a fixed clock, so the saved `day` is known: `dg launch --now 2026-03-10T09:00:00`.
- `walk.pdf` is imported and open: `dg wait --css '[data-current-page="1"]'`.
- No sessions yet: `dg db "SELECT count(*) AS n FROM reading_sessions"` is `0`.

- **Start a stopwatch.** Run `dg click --role button --name Timer`, `dg click --role button --name Start`, then `dg wait --css .reading-timer --attr data-status --value running`.
- **Counting.** After a few seconds, run `dg get --role timer --name "Reading time"`. The text is `mm:ss` and above `00:00`.
- **Pause saves.** Run `dg hover --role timer --name "Reading time"`, `dg click --role button --name Pause`, `dg wait --css .reading-timer --attr data-status --value paused`, then `dg db "SELECT day, seconds, mode, target_seconds FROM reading_sessions"`. One row has `2026-03-10`, `stopwatch`, a null target, and the seconds the clock shows. Read the clock again a second later: it has not moved.
- **Paused look.** Move the pointer away with `dg hover --css .reader-title`, then run `dg screenshot --path timer/00-paused.png`. The pill has inverted colours and a pause icon, and the same size as while it runs.
- **Resume and stop.** Run `dg hover --role timer --name "Reading time"`, `dg click --role button --name Resume`, `dg screenshot --path timer/01-running.png`, `dg hover --role timer --name "Reading time"`, `dg click --role button --name Stop`, then `dg wait --css .reading-timer --attr data-status --value idle`. `dg wait --text "of reading time"` finds `Saved <mm:ss> of reading time`, and the table still has one row, with those seconds.
- **Discard and undo.** Start a stopwatch, wait until the clock passes `00:02` and choose `Pause` as above. Note the new row's `id`, `day` and `seconds`. Run `dg hover --role timer --name "Reading time"`, then `dg click --role button --name Discard`. The message `Reading time discarded` appears and the row is gone. Within 10 s, run `dg click --role button --name Undo --exact`. The row is back with the same `id`, `day` and `seconds`, and the `Saved` message appears. Discard a session of at least 1 s again and choose `Library` before `Undo`: the result is the same, and the card's total goes up. To see it in statistics instead, choose `Library`, then `Statistics`, then `Undo`, all within 10 s: `All time` goes up.
- **Reopen the book.** The last step ends outside the reader. Run `dg click --role button --name Library` if `Statistics` is open, then `dg click --css '.book-card:has-text("Un paseo entre páginas")'` and `dg wait --css '[data-current-page="1"]'`.
- **Short countdown.** Run `dg click --role button --name Timer`, `dg click --role radio --name "Countdown"`, `dg click --role radio --name Custom`, `dg fill --role textbox --name "Countdown minutes" --value "0,05"`, `dg click --role button --name Start`, then `dg wait --text "Time's up"`. `dg get --css .reading-timer --attr data-status` reads `finished`, and the newest session row is `countdown` with `seconds` 3 and `target_seconds` 3.
- **Keep reading.** Run `dg click --role button --name "Keep reading"`, then `dg wait --css .reading-timer --attr data-status --value running` and `dg wait --role timer --name "Reading time" --contains 00:02`. Stopping sooner saves nothing (see Gotchas). Stop it with `dg hover --role timer --name "Reading time"` and `dg click --role button --name Stop`. One more row appears, a `stopwatch` with its own `id`.
- **Leaving saves.** Start a stopwatch: run `dg click --role button --name Timer`, `dg click --role radio --name Stopwatch`, `dg click --role button --name Start`. Wait until the clock passes `00:02`, and run `dg click --role button --name Library` without pausing. A new row holds those seconds.
- **Keyboard.** Open the book again. Run `dg press --key Alt+s`, then `dg wait --css .reading-timer --attr data-status --value running`. After the clock passes `00:01`, `dg press --key Alt+p` gives `paused`, `dg press --key Alt+s` gives `running`, and `dg press --key Alt+c` gives `idle`. One more `stopwatch` row holds the seconds.
- **Keyboard in an EPUB.** Import and open `garden.epub`, run `dg click-text --frame epub --role heading --name "El umbral"`, then press the same keys. The statuses are the same, and `dg press --key ArrowRight` still turns one page.
- **Typing guard.** In `walk.pdf`, start the timer, run `dg select-text --text "Pagina 1: El jardin de las palabras"`, `dg click --role button --name "Add comment"`, then `dg press --key Alt+p`. The status stays `running`. Run `dg press --key Escape` and `dg click --role button --name Library`.
- **Card.** Run `dg get --css '.book-card:has-text("Un paseo entre páginas")'`. The card reads `<total> reading`, the sum of the rows, such as `<1 min reading`. Run `dg errors`.

## Gotchas

- A session row exists only after the first save. A stopwatch that has run for 5 s and was never paused has no row yet. The heartbeat writes one after about 15 s.
- A session under 1 s is not stored: `seconds` must be above 0. `Stop` then says `Nothing saved. The timer ran for less than a second.`, and `Discard` offers no `Undo`.
- If the delete fails, the time stays stored and the error offers `Retry` for 10 s.
- If the save after `Stop` or `Undo` fails, the error offers `Retry` and stays until a save succeeds or the reader closes it.
- `Undo` needs `--exact`, because a PDF has `Undo last stroke`.
- Pausing, leaving the reader and the 15 s save show no message.
- The presets are radios named `15 min`, `25 min`, `30 min` and `45 min`. With `Custom` chosen and the field empty, `Start` is disabled.
- The `Timer` popover remembers its last choice while the book stays open. After the short countdown it reopens on `Countdown`, `Custom` and `0,05`, so choose `Stopwatch` again before a stopwatch step.
- The custom field takes a comma or a point as the decimal mark. The smallest value is 0.05 minutes, which is 3 s.
- `day` comes from main's clock, which `--now` sets. Without `--now` it is today's local date.
- `Alt+s` with `Custom` chosen and no valid minutes opens the `Timer` popover and starts nothing.
- After `Time's up`, `Alt+s` keeps reading and `Alt+c` closes the card. `Close` and `Alt+c` confirm the saved time. `Discard` on the card deletes it.
- `dg press` sends `key` `s` for Option+S, but a Mac keyboard sends `ß`. `tests/unit/shortcuts.test.ts` covers the second.
- The timer belongs to the open book. Leaving the reader ends it, so it never runs in the library.
- The clock is computed from timestamps. Do not prove a pause with one reading: read the clock, wait, and read it again.

# Reading timer

A control in the bottom-left corner of the reader times the open book. The stopwatch counts up. The countdown counts down from a preset or a custom number of minutes, stops itself without a sound, and offers to keep reading on a stopwatch. Time is saved as reading sessions.

## Sub-features

- `timer-stopwatch` starts, pauses, resumes and stops a stopwatch.
- `timer-countdown` runs a countdown of 15, 25, 30 or 45 minutes, or a custom duration.
- `timer-finish` shows `Tiempo cumplido` when a countdown ends, with `Seguir leyendo`.
- `timer-save` saves the session on pause, on stop, on leaving the reader, on quit, and about every 15 s while running.
- `timer-card` shows the book's total time on its library card.

## How to get to it (user POV)

- Open any book and choose the timer icon (`Temporizador`) in the bottom-left corner.
- Pick `Cronómetro` or `Cuenta atrás`, a duration for the countdown, then `Empezar`.
- While it runs, only the clock shows. Point at it to reveal `Pausar` (or `Reanudar`) and `Detener`.

## Driving it with control-dogear

Preconditions:

- The session was launched with a fixed clock, so the saved `day` is known: `dg launch --now 2026-03-10T09:00:00`.
- `walk.pdf` is imported and open: `dg wait --css '[data-current-page="1"]'`.
- No sessions yet: `dg db "SELECT count(*) AS n FROM reading_sessions"` is `0`.

- **Start a stopwatch.** Run `dg click --role button --name Temporizador`, `dg click --role button --name Empezar`, then `dg wait --css .reading-timer --attr data-status --value running`.
- **Counting.** After a few seconds, run `dg get --role timer --name "Tiempo de lectura"`. The text is `mm:ss` and above `00:00`.
- **Pause saves.** Run `dg hover --role timer --name "Tiempo de lectura"`, `dg click --role button --name Pausar`, `dg wait --css .reading-timer --attr data-status --value paused`, then `dg db "SELECT day, seconds, mode, target_seconds FROM reading_sessions"`. One row has `2026-03-10`, `stopwatch`, a null target, and the seconds the clock shows. Read the clock again a second later: it has not moved.
- **Resume and stop.** Run `dg hover --role timer --name "Tiempo de lectura"`, `dg click --role button --name Reanudar`, `dg screenshot --path timer/01-running.png`, `dg hover --role timer --name "Tiempo de lectura"`, `dg click --role button --name Detener`, then `dg wait --css .reading-timer --attr data-status --value idle`. The table still has one row, with more seconds.
- **Short countdown.** Run `dg click --role button --name Temporizador`, `dg click --role radio --name "Cuenta atrás"`, `dg click --role radio --name Otra`, `dg fill --role textbox --name "Minutos de la cuenta atrás" --value "0,05"`, `dg click --role button --name Empezar`, then `dg wait --text "Tiempo cumplido"`. `dg get --css .reading-timer --attr data-status` reads `finished`, and the newest session row is `countdown` with `seconds` 3 and `target_seconds` 3.
- **Keep reading.** Run `dg click --role button --name "Seguir leyendo"`, then `dg wait --css .reading-timer --attr data-status --value running`. Stop it with `dg hover --role timer --name "Tiempo de lectura"` and `dg click --role button --name Detener`. A third row appears, a `stopwatch` with its own `id`.
- **Leaving saves.** Start a stopwatch, wait until the clock passes `00:02`, and run `dg click --role button --name Biblioteca` without pausing. A new row holds those seconds.
- **Card.** Run `dg get --role button --name "Un paseo entre páginas"`. The card reads `<total> de lectura`, the sum of the rows, such as `9 s de lectura`. Run `dg errors`.

## Gotchas

- A session row exists only after the first save. A stopwatch that has run for 5 s and was never paused has no row yet. The heartbeat writes one after about 15 s.
- A session under 1 s is not stored: `seconds` must be above 0.
- The presets are radios named `15 min`, `25 min`, `30 min` and `45 min`. With `Otra` chosen and the field empty, `Empezar` is disabled.
- The custom field takes a comma or a point as the decimal mark. The smallest value is 0.05 minutes, which is 3 s.
- `day` comes from main's clock, which `--now` sets. Without `--now` it is today's local date.
- The timer belongs to the open book. Leaving the reader ends it, so it never runs in the library.
- The clock is computed from timestamps. Do not prove a pause with one reading: read the clock, wait, and read it again.

# Dogear verification map

This folder is the maintained source for verifying what a reader can do in Dogear. Read this index before driving the app, then use the matching feature file as the recipe. Commands are explained in `../SKILL.md`.

## Baseline preconditions

- `pnpm build` ran after the last source change.
- `dg launch` printed `ready: true`, and `dg doctor` exits 0 with no `problems`.
- The session started on an empty data folder: `0 books` and the empty state `Your next read starts here`.
- The fixtures exist: `tests/fixtures/walk.pdf` (`Un paseo entre páginas`, author `Dogear`, 8 pages, each with the line `Pagina N: El jardin de las palabras`), `tests/fixtures/garden.epub` (`El jardín de las palabras`, chapters `El umbral`, `El jardín`, `La vuelta`, no cover) and `tests/fixtures/cover.epub` (`Un libro bajo el sol`, the same chapters with a declared cover image).
- Every shell call starts with `dg() { node .agents/skills/verify-dogear/scripts/control-dogear.mjs "$@"; }`.
- Never drive an app this run did not launch.
- The harness window emulates a light system theme and reduced motion. See [Appearance](./appearance.md) for the app theme.

## Driving conventions

- Start each recipe from the baseline unless its preconditions say otherwise. A recipe that needs a book imports it first with `dg import`.
- Prefer `--role` and `--name` to `--css`. Use `--css` for the state attributes the recipes name, and for a book's card, `.book-card:has-text("<title>")`, because the card's `Export` button holds the title too.
- Treat every command as literal. Keep quotes and flags unchanged. Fixture book content stays in Spanish. Regex selectors below use a dot for accented letters in fixture titles; prose spells them with Unicode escapes.
- `Library` in the top bar returns to the library from a reader or from statistics. From a reader the cover swings shut over the reader as it shrinks back to its card (about 500 ms), and opening a card runs the same animation the other way, with the cover swinging open on a hinge (left for an odd PDF page, right for an even one). Statistics switches instantly. The harness emulates `prefers-reduced-motion: reduce`, so under it every switch is instant; wait for the reader text before a raw mouse step all the same.
- The top bar starts with the app icon and `Dogear` in the library, and with a back button elsewhere. On macOS and Windows there is no separate title bar: the close, minimize and zoom buttons sit at the left of the top bar on macOS and at the right on Windows, and dragging an empty part of the top bar moves the window. `dg screenshot` does not draw those buttons and `dg click` does not go through the drag area, so check them in a `dg launch --visible` window with a capture of the screen (`screencapture -l <window id>` on macOS) and real mouse events.
- Wait with `dg wait` on the state the step names. Sleep only for the two timed product rules: a page counts after about 3 s, and the timer saves about every 15 s.
- One session holds one data folder. To start again from empty, `dg stop` and `dg launch`.

## Proof and skip reporting

- Capture the action and the resulting state, not only the final screen: `dg snapshot` or `dg screenshot` at each step that matters.
- A mutation proof includes a second view of the stored value: `dg db`, and the same state after `dg relaunch`.
- Finish with `dg errors` and require an empty list.
- Save artifacts under the feature's name, such as `read-pdf/01-page-5.png`. `log.jsonl` records the commands and results by itself.
- Report an entry point you could not reach with the command you tried and the reason. Do not report it as verified through another entry point.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph on what the reader sees. It then has exactly four H2 sections in this order.

1. `Sub-features` lists short IDs, one line per behavior.
2. `How to get to it (user POV)` lists every entry point a reader has.
3. `Driving it with control-dogear` starts with `Preconditions:` and uses labeled bullets that pair each reader action with the exact command and the observable result.
4. `Gotchas` lists what can waste or invalidate a run.

Keep implementation details out. Name reader paths, stable handles, required state, commands and observable proof.

## Features

- [Import books](./import.md) covers the import button, the empty-state button, file drop, the stored copy and duplicate imports.
- [Export a book](./export.md) covers the export button on a card, the choices in its dialog, and the new PDF or EPUB.
- [Book details](./details.md) covers renaming from a card, the `Details` tab, what Dogear reads from a file and what it writes back into its copy.
- [Read a PDF](./read-pdf.md) covers opening, page jump, keyboard and button navigation, zoom, and progress that survives a relaunch.
- [Read an EPUB](./read-epub.md) covers opening, previous and next, keyboard page turns, the table of contents, and the position that survives a relaunch.
- [Notes and marks](./marks.md) covers highlights, comments, sticky notes, PDF ink, the notes panel and the colour circles.
- [Reading timer](./timer.md) covers the stopwatch, the countdown, the keyboard shortcuts, the sessions they save, and discarding one.
- [Appearance](./appearance.md) covers the app theme, the app colour, the reading themes for PDF and EPUB, the contrast and brightness sliders, EPUB typography, legible marks and persistence.
- [Settings](./settings.md) covers the Settings page and changing, refusing and resetting the timer shortcuts.
- [Translation](./translate.md) covers translating selected text in a PDF and an EPUB, its failures and how it is cancelled, and the language, the AI provider, its API key and its model in Settings.
- [Updates](./updates.md) covers the Updates section of Settings and the update button in the library.
- [About](./about.md) covers the version, the update status and the links on the About page, and the way there and back from Settings.
- [Statistics](./stats.md) covers pages read per day, streaks, totals, the heatmap and the books table.

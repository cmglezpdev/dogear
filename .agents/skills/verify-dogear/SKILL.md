---
name: verify-dogear
description: "Drive the real Dogear desktop app (Electron, English UI) the way a reader does and capture proof: import a PDF or EPUB, read, highlight, annotate, export, run the timer, open statistics, relaunch, and read the SQLite database. Use after changing main, preload, renderer or shared code, when asked to verify, prove, reproduce or screenshot behavior in the running app, or when the unit and E2E tests do not cover what you changed."
---

# Verify Dogear

Dogear is a local Electron reader for PDF and EPUB books. Its only user surface is one desktop window. There is no CLI, server or network API. The development build that this skill drives never looks for updates. Its only network requests are to an AI provider, when you save an API key in Settings, when Settings loads the models of a saved key, and when you choose `Translate` in a book. With the provider `Local` they go to Ollama and LM Studio on this computer. This skill launches the built app on a throwaway data folder, drives it with real clicks, keys and mouse drags, and leaves evidence on disk.

`scripts/control-dogear.mjs` is the whole harness. `launch` starts a background daemon that holds one app through the E2E `launch()` helper in `tests/e2e/helpers.ts`. Every other command sends one step to that daemon and prints JSON. A failed step prints the Playwright error and exits 1.

Shell functions do not survive between tool calls, so start every shell call with this line. The recipes below and in `features/` assume it.

```sh
dg() { node .agents/skills/verify-dogear/scripts/control-dogear.mjs "$@"; }
```

Read `features/README.md` before driving, then the file for the feature you changed.

## Launch

Run from the repository root with Node 26 and pnpm 12.

```sh
pnpm install          # once per checkout
pnpm build            # after every source change: the harness runs out/, not the dev server
dg launch             # add --now 2026-03-10T09:00:00 to start the app's clock on a chosen day
```

`launch` creates an empty data folder with `mkdtemp` (`$TMPDIR/dogear-verify-XXXXXX`), starts Electron with `DOGEAR_USER_DATA` set to it and `DOGEAR_BACKGROUND=1`, and returns only after the heading `Your library` is visible. By then main has run every migration and answered `books:list`, so the app is usable, with an empty library. It prints `ready: true`, the `data` folder and the `evidence` folder.

- The window is invisible and never takes focus. Screenshots still work. `dg launch --visible` shows it, and then it does take focus.
- There is no seed data. Import the CC0 fixtures `tests/fixtures/walk.pdf` (8 pages, title `Un paseo entre páginas`) and `tests/fixtures/garden.epub` (title `El jardín de las palabras`). `pnpm fixtures` regenerates them.
- `dg relaunch [--now <ISO>]` quits the app normally and starts it again on the same data. Use it to prove persistence, to load a new build, and to move to another day.
- Teardown is `dg stop`. See Cleanup.

Sessions are isolated. Each has its own data folder, port, token and evidence folder, so several can run side by side with `--session <name>` on every command (default `default`). `launch` refuses a session name that is already running. The harness never touches the installed app's library in `~/Library/Application Support/dogear` (`%APPDATA%\dogear` on Windows) or a checkout's `.dogear-dev/`, and never attaches to an app it did not start, such as a `pnpm dev` window.

## Doctor

```sh
dg doctor
```

Read-only. Run it first whenever a step fails in a way you do not understand. It exits 0 with `"ok": true` only when all of these hold, and otherwise lists `problems`:

- the session exists, its daemon is alive and answers with the session's token
- the Electron process is alive, with its window title and URL
- no renderer console errors or uncaught exceptions since launch
- the data folder has a database (`schemaVersion` is `PRAGMA user_version`, 7 with the book details)
- `out/` is not older than `src/`, was not rebuilt after launch, and `HEAD` has not moved since launch

A stale-build problem means the app you are driving is not the code you changed. Run `pnpm build` and `dg relaunch`.

## Drive

Targets use accessible roles and names first. The UI is in English, and names are literal.

| Target flag | Meaning |
| --- | --- |
| `--role <role> --name <name>` | Accessible role and name. The name matches as a substring unless `--exact`. `--name '/^Notes/'` is a regular expression. |
| `--text <text>` | Visible text, with the same `--exact` and regex rules. |
| `--css <selector>` | For state the app exposes as attributes: `[data-current-page="5"]`, `.pdf-highlight`, `.reading-timer`. |
| `--in <css>` | Narrows any target to inside this element. Give one of `--role`, `--text`, `--css`, plus `--in` if needed. |
| `--nth <n>` | Picks one match, 0-based. Without it, more than one match is an error. |
| `--frame epub` | Looks inside Foliate's EPUB section frames. Required for any text of an EPUB book. |

| Command | What it does |
| --- | --- |
| `dg import <file> [--name "Import a book"]` | Answers the native file dialog with `<file>` and clicks the import button (`Import` by default). |
| `dg export <file>` | Answers the native save dialog with `<file>` and clicks `Export…` in the open `Export book` dialog. `dg export --cancel` answers it as canceled instead. |
| `dg drop <file>` | Drops the file on the window as an OS file drag. |
| `dg click`, `dg hover` + target | Real pointer click or hover. |
| `dg fill` + target `--value <text>` | Replaces a field's content. |
| `dg press --key <key>` [+ target] | Presses a key. With a target it focuses the target first. |
| `dg select-text` + target | Drags the mouse across the element's text, as a reader selecting it. |
| `dg click-text` + target | Clicks in the middle of the element's text. Use it to open an existing highlight. |
| `dg click-at` + target `--at x,y` | Clicks at a fraction (0..1) of the target's box. |
| `dg drag` + target `--from x,y --to x,y` | Presses, moves and releases between two fractions of the target's box. Ink and eraser strokes. |
| `dg wait` + target | Waits up to 10 s (`--timeout <ms>`) for visible. Or `--state hidden`, `--count <n>`, `--contains <text>`, `--value <text>`, `--attr <name> --value <text>`. |
| `dg get` + target [`--attr <name>`] | Prints `count`, the first match's text, its field value, and the attribute. |
| `dg resize --width <px> --height <px>` | Resizes the window. |
| `dg snapshot [--path <file>]` | Saves and prints the ARIA tree of the window. The fastest way to see names and state. |
| `dg screenshot [--path <file>]` [+ target] | Saves a PNG of the window or of one element. |
| `dg errors` | Prints renderer console errors and uncaught exceptions since launch. |
| `dg db "<SQL>"` | Runs one read-only query on the session's `dogear.db`. Safe while the app runs. |
| `dg relaunch [--now <ISO>]` | Normal quit, then start again on the same data. |
| `dg run <script.mjs> [args...]` | Runs a script inside the daemon for what the steps cannot express. |

A `run` script default-exports `async ({ app, page, expect, helpers, data, evidence, args, relaunch })`. `page` is the Playwright page, `helpers` is `tests/e2e/helpers.ts`, and its return value is printed. Keep such scripts in the scratchpad, not in the repo.

Wait on the app's own state, never on a fixed sleep, except where the product itself is time-based: a page counts as read after about 3 s, and the timer saves about every 15 s. For those, poll the database:

```sh
until dg db "SELECT count(*) AS n FROM page_visits" | grep -q '"n": 1'; do sleep 1; done
```

## Evidence

Everything goes to the `evidence` folder that `launch` prints: `.verify-dogear/evidence/<session>-<UTC stamp>/`. It is gitignored and survives `dg stop`.

- `log.jsonl` is written for you. It holds every step, its arguments, its result or error, and every `db` query with its rows, in order. It is the action transcript.
- `--path` on `snapshot` and `screenshot` is relative to the evidence folder. Name files by feature and step: `read-pdf/02-page-5.png`.

A proof meets all of these:

- It follows a path a reader can take: clicks, keys, drags, the import and save dialogs or a file drop. Do not call `window.dogear.*`, IPC channels or database writes to set state up, and do not use `run` to reach into main.
- It captures the action and the resulting state: a snapshot or screenshot before and after, not only the final screen.
- It checks the side effect next to what is visible: the row in `dogear.db` with `dg db`, and for imports the copied file under `<data>/library/<bookId>/`.
- For anything that must persist, it shows the state again after `dg relaunch`.
- It ends with `dg errors` returning an empty list.

The only stubs are the native file dialogs in `dg import` and `dg export`, the same ones the E2E tests stub. The dialogs themselves are never opened, so file-type filtering, multi-selection, the suggested file name and the question before replacing a file stay unverified. `dg drop` uses no stub. `--now` moves the main process clock only: it is how to reach another day, and a proof that depends on it says so.

Report what you could not reach as not verified, with the command you tried. Never report an entry point as verified through a different one.

## Cleanup

```sh
dg stop
```

`stop` quits the app normally, ends the daemon, deletes the session's temporary data folder and its state file, and prints the evidence folder, which it keeps. Run it after every run, including failed ones. `dg launch --keep-data` keeps the data folder after `stop` when you need the database afterwards.

If the daemon no longer answers, `stop` signals only the daemon process recorded for this session, after checking that the process is still this script. Never `pkill Electron` or kill by name: the user's own Dogear and other sessions would die with it. After `stop`, confirm with `ls` that the evidence folder is still there.

## Helpers

`scripts/control-dogear.mjs` is the only helper, and every command it has is in the Drive table. Session state and the daemon log are in `.verify-dogear/sessions/<session>.json` and `.log`. Read the log when `launch` fails.

The harness imports `launch`, `selectWithMouse`, `clickText` and `answerSaveDialog` from `tests/e2e/helpers.ts`, so it starts the app exactly as the E2E tests do. A change to those helpers changes this skill too.

## Feature map

`features/README.md` indexes one recipe per feature: import, export, book details, PDF reading, EPUB reading, notes and marks, the timer, appearance, settings, translation, updates, about, and statistics. When the app gains or changes a feature, update the map in the same change.

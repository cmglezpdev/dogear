# Dogear

## Commands

Use Node 24 and pnpm 11.

- `pnpm install`
- `pnpm dev`
- `pnpm build`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm test:e2e`
- `pnpm fixtures` regenerates original CC0 PDF/EPUB fixtures.
- `pnpm verify:dev` launches the development app with temporary data and checks renderer errors.
- `pnpm verify:reading-time` checks the reading-time rules over every timer action sequence up to a bound.
- `bash scripts/setup-worktree.sh` copies the git-ignored local files listed in the script (`.claude/settings.json` today) from the main checkout into a worktree. T3 runs it when it creates a worktree (`t3.json`). Add new ignored files, such as `.env`, to its `FILES` list.

Keep changes working in Codex and Claude Code. Use English identifiers and commits, English product copy. Leave `.claude/settings.json` alone. Milestone 2 adds local highlights, comments, sticky notes and PDF ink. Milestone 3 adds a reading timer, pages read per day, and a statistics screen with streaks and a heatmap. Keep networking, accounts, sync, MCP, search, packaging, installers and updates out of scope.

## Ownership and data contract

- Main owns SQLite and the internal library. Use built-in `node:sqlite`, never a native SQLite package.
- The renderer never accesses the filesystem. Use the shared typed IPC API through preload with `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`. Validate IPC payloads with zod in main. Subframes cannot invoke handlers.
- The shared source of truth is `src/shared/contracts.ts`. `Locator` is `{ kind: 'pdf'; page: number }`, 1-based, or `{ kind: 'epub'; cfi: string }`. Every future feature anchors on this union. Store progress separately as a fraction from 0 to 1.
- Library files live at `<userData>/library/<bookId>/book.<ext>`. `bookId` is SHA-256 of the copied file bytes. Importing identical bytes converges on one row and one stored file. Never read the original again after import.
- SQLite lives at `<userData>/dogear.db`. Maintain an ordered list of migrations and `PRAGMA user_version`. Later milestones add migrations instead of replacing the database.
- `books` fields are `id`, `format` (`pdf` or `epub`), `title`, nullable `author`, original `file_name`, `added_at`, nullable `last_opened_at`, nullable JSON `locator`, real `progress` in 0..1, and nullable integer `total_pages` for PDF only.
- Migration 2 adds annotations with UUIDs, book foreign keys and cascade deletion. Annotation locators use the existing Locator union. PDF geometry is normalized to 0..1. EPUB highlights use range CFIs; EPUB notes use CFIs, with no fixed geometry or ink. Each highlight stores its quote. An annotation `body` is Markdown, edited and shown through one Tiptap schema (`src/renderer/src/readers/RichText.tsx`) and never rendered as stored HTML; legacy plain-text bodies are valid Markdown, and `plainText()` in `src/shared/markdown.ts` is the projection for search, export and labels. Links open in the system browser only for `http`, `https` and `mailto`. Main persists every annotation edit immediately.
- Ink is an annotation with `ink` strokes of normalised points, drawn on a per-page SVG overlay that only captures pointer events while the pen or eraser is active. The pen, eraser and undo are PDF-only. The eraser removes whole strokes.
- Migration 3 adds the reading facts and nothing else. `page_visits` has primary key (`book_id`, `day`, `page`) and cascades on book delete; one row means that page was read that local day. `reading_sessions` holds `id` (UUID), `book_id`, `day`, `started_at`, `seconds` (active time, pauses excluded), `mode` (`stopwatch` or `countdown`) and `target_seconds`, set for a countdown only; a CHECK and the zod union both make the other combinations unrepresentable. Store no totals, streaks or per-day counters: every statistic is a query over these tables (`src/main/reading.ts`, with the pure date maths in `src/shared/stats.ts`).
- Migration 4 drops the historical `color_labels` table. Annotation colours have no assigned meanings.
- Main computes every `day` (`YYYY-MM-DD`, local time) from its clock; the renderer never sends one. A session's day is the day it started. The renderer upserts a running session by `id` with its current `seconds` about every 15 s and on pause, stop, leaving the reader and quit; every save carries `started_ms_ago`, the clock time since the timer started with pauses included, and main subtracts it from its own clock, so the start is right even when the first save comes after a pause or a sleep. The first save fixes `started_at` and `day`, and later saves only raise `seconds`. A page counts only after it has been the current page for about 3 s, so jumps do not count the pages skipped. A PDF `page` is the real page. An EPUB `page` is Foliate's 1-based location number (`location.current + 1` of `location.total`), which is approximate, and the UI says so. A day counts for the streak when it has a page visit or a saved session; the current streak is alive while the last counted day is today or yesterday.
- The timer is one reducer (`src/renderer/src/timer/reducer.ts`) over `idle`, `running`, `paused` and `finished`. Events carry their own timestamp, and elapsed time comes from timestamps, never from counting interval ticks. A countdown that ends stops itself, makes no sound, and offers to keep reading as a new stopwatch session. A custom countdown is in minutes and accepts decimals down to 0.05.
- Migration 5 adds the cover state `pending` → `ready` | `none`; imports and existing books start pending. The renderer encodes a JPEG, main validates it and stores it once at `<userData>/library/<bookId>/cover.jpg`, served through `dogear://cover/<bookId>` only when ready. Only a book with no usable cover becomes `none`; a failed render stays pending and retries at the next launch, and launch sends a ready cover whose file is missing or empty back to pending.
- Serve books through privileged `dogear://book/<bookId>` with Range support. Never give the renderer a filesystem path or transfer whole books over IPC. Foliate can fetch its EPUB through the protocol.
- `DOGEAR_USER_DATA` overrides Electron's data folder. Every automated test must use a temporary folder.
- `DOGEAR_BACKGROUND=1` is test-only: the app hides its Dock icon and shows its window inactive, transparent and click-through, so it never takes focus or draws on screen. The E2E `launch()` helper and `pnpm verify:dev` set it; `DOGEAR_E2E_VISIBLE=1 pnpm test:e2e` runs the E2E tests with visible windows.
- `DOGEAR_NOW` is test-only. An ISO date-time (local time when it has no offset) sets where the main process clock starts, for example `2026-03-10T09:00:00`; time keeps passing from there. E2E tests relaunch with different values to read on different days. Unit tests pass a `Clock` to `LibraryDatabase` instead.
- Main debounces progress writes and flushes on navigation and normal quit. PDF rendering mounts only pages near the viewport. Preserve PDF.js selectable text and Foliate's CFI navigation.
- Opening a book and returning to the library run through `transition()` (`src/renderer/src/viewTransition.ts`), a View Transition that morphs the focused card's cover into `.reader-layout` and back through the single name `book-surface`. It runs inside `flushSync` and never awaits the document or the cover, so the first page is not delayed. With `prefers-reduced-motion: reduce` the switch is instant. Statistics navigation is never animated.
- Keep the production CSP strict. EPUB scripts and external resources must not execute. Development uses a per-run nonce for Vite's React preamble.

## Code style

- Import through aliases: `@/` is the renderer source, `@shared/` is `src/shared`, `@main/` is `src/main`. Same-folder `./x` imports are fine. `pnpm lint` rejects `../` imports, `@/` outside the renderer, and `@main/` outside main and the tests.
- Prettier owns line wrapping (`.prettierrc.json`, width 100). `pnpm lint` fails on unformatted files. Run `pnpm format` to apply Prettier and the ESLint autofixes.
- ESLint requires a blank line after the imports, after declarations and `if` statements, before `return`, and around functions, multi-line blocks, multi-line expression statements and exports. Consecutive one-line declarations, and consecutive `if` guards, may stay together.
- The linter cannot see logical groups, so add them yourself: group hooks by concern, separate guards from the main work and the steps of a long function, and put a blank line between large JSX regions. In a long file or component, a short section comment (`// Toolbar`, `{/* Notes panel */}`) names each region.
- `components/ui` and Markdown files are outside Prettier and the blank-line rules.

## UI components

Build renderer UI from shadcn/ui components in `src/renderer/src/components/ui`, imported from `@/components/ui/...`. `pnpm lint` rejects raw controls (`<button>`, `<input>`, `<select>`, `<textarea>`, `<table>`, ...), hand-made ARIA widgets (`role="dialog"`, `role="tab"`, `aria-pressed`, ...), `title` hints, `gap-*` on a `ToggleGroup` without `spacing` or on a `ButtonGroup` (both keep their children joined), and colour literals in `className` anywhere else in the renderer, and inline `eslint-disable` comments have no effect there. When a control is missing, add the shadcn component with `pnpm dlx shadcn@latest add <name>` (list: https://ui.shadcn.com/docs/components) instead of writing one. Files in `components/ui` come only from that command; change one by hand only to fix a real bug. Every colour is a token in a `:root` block of `style.css`: the shadcn tokens, plus app tokens such as `--progress` and `--cover-pdf`. `pnpm lint` also runs `scripts/check-css-tokens.mjs`, which rejects hex, `rgb()` and `hsl()` colours in renderer CSS outside `:root`.

Lint cannot see components rebuilt from `div`s and CSS (a card, a dropdown, a collapsible section). The `shadcn-audit` skill reviews the changed renderer files for those and lists the component to use. Two Sonnet reviewers read each block of files independently; a finding is reported only when both find it or the orchestrator verifies its evidence, and the design choices in `.agents/skills/shadcn-audit/accepted.md` are never reported. Only the user runs it, because it starts two reviewers per block of changed files: when a change touches renderer UI, end your report by reminding the user to run `/shadcn-audit` (Codex: `$shadcn-audit`), and do not run it yourself.

## Skill folders

Project skills live in `.agents/skills/<name>/`, where Codex reads them. `.claude/skills/<name>` is a relative symlink to that folder for Claude Code. `agents/openai.yaml` with `allow_implicit_invocation: false` and `disable-model-invocation: true` keep a skill user-only in both.

## Code discovery

Prefer codebase-memory-mcp `search_graph`, `trace_path`, `get_code_snippet`, and `query_graph` over filesystem code search. Index this repository if absent. Fall back to `rg` for string literals, configuration, or incomplete graph coverage.

## Verification

Unit tests cover import copies, idempotence, concurrent imports, migrations including upgrades from milestone 1, database progress round-trips, debounced writes, annotation schemas, annotation round-trips, cascade deletion, migration 3 on top of a milestone 2 database, migration 4 removing colour labels while preserving annotations, idempotent page visits, converging session upserts, streak and heatmap queries over a seeded history, the timer reducer, and accent-insensitive notes search over plain text. `tests/e2e/transition.spec.ts` checks that both directions create `::view-transition` animations and that reduced motion creates none. Electron Playwright tests use `_electron.launch`, stub only the calls that hand control to the operating system (the native dialog and `shell.openExternal`), and exercise both readers after deleting import sources and relaunching. Save reader screenshots under `tests/e2e/screenshots/`. Run all four checks before committing behavior changes. To prove a change in the running app, use the `verify-dogear` skill (`.agents/skills/verify-dogear/`): it launches the built app on a temporary data folder, drives it as a reader through `scripts/control-dogear.mjs`, and keeps evidence in the gitignored `.verify-dogear/evidence/`. Update its `features/` map when a feature changes. When a change touches the timer, `ReadingLog.saveSession` or the session contract, run `pnpm verify:reading-time` and follow the `verify-reading-time` skill: it runs every sequence of timer actions up to a bound through the real reducer, hook and SQLite save. CI (`.github/workflows/ci.yml`) runs the same four checks on a macOS runner for every pull request and every push to `main`, and uploads `test-results/` and the screenshots when a step fails. When you add a check, add it to that workflow too.

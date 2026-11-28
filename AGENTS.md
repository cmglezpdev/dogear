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

Keep changes working in Codex and Claude Code. Use English identifiers and commits, Spanish product copy. Leave `.claude/settings.json` alone. Milestone 2 adds local highlights, comments, sticky notes and PDF ink. Keep networking, accounts, timers, stats, heatmaps, sync, MCP, search, packaging, installers and updates out of scope.

## Ownership and data contract

- Main owns SQLite and the internal library. Use built-in `node:sqlite`, never a native SQLite package.
- The renderer never accesses the filesystem. Use the shared typed IPC API through preload with `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`. Validate IPC payloads with zod in main. Subframes cannot invoke handlers.
- The shared source of truth is `src/shared/contracts.ts`. `Locator` is `{ kind: 'pdf'; page: number }`, 1-based, or `{ kind: 'epub'; cfi: string }`. Every future feature anchors on this union. Store progress separately as a fraction from 0 to 1.
- Library files live at `<userData>/library/<bookId>/book.<ext>`. `bookId` is SHA-256 of the copied file bytes. Importing identical bytes converges on one row and one stored file. Never read the original again after import.
- SQLite lives at `<userData>/dogear.db`. Maintain an ordered list of migrations and `PRAGMA user_version`. Later milestones add migrations instead of replacing the database.
- `books` fields are `id`, `format` (`pdf` or `epub`), `title`, nullable `author`, original `file_name`, `added_at`, nullable `last_opened_at`, nullable JSON `locator`, real `progress` in 0..1, and nullable integer `total_pages` for PDF only.
- Migration 2 adds annotations with UUIDs, book foreign keys and cascade deletion. Annotation locators use the existing Locator union. PDF geometry is normalized to 0..1. EPUB highlights use range CFIs; EPUB notes use CFIs, with no fixed geometry or ink. Each highlight stores its quote. Main persists every annotation edit immediately. A single color_labels row stores the four editable Spanish color meanings.
- Ink is an annotation with `ink` strokes of normalised points, drawn on a per-page SVG overlay that only captures pointer events while the pen or eraser is active. The pen, eraser and undo are PDF-only. The eraser removes whole strokes.
- Serve books through privileged `dogear://book/<bookId>` with Range support. Never give the renderer a filesystem path or transfer whole books over IPC. Foliate can fetch its EPUB through the protocol.
- `DOGEAR_USER_DATA` overrides Electron's data folder. Every automated test must use a temporary folder.
- Main debounces progress writes and flushes on navigation and normal quit. PDF rendering mounts only pages near the viewport. Preserve PDF.js selectable text and Foliate's CFI navigation.
- Keep the production CSP strict. EPUB scripts and external resources must not execute. Development uses a per-run nonce for Vite's React preamble.

## Code discovery

Prefer codebase-memory-mcp `search_graph`, `trace_path`, `get_code_snippet`, and `query_graph` over filesystem code search. Index this repository if absent. Fall back to `rg` for string literals, configuration, or incomplete graph coverage.

## Verification

Unit tests cover import copies, idempotence, concurrent imports, migrations including upgrades from milestone 1, database progress round-trips, debounced writes, annotation schemas, annotation round-trips and cascade deletion. Electron Playwright tests use `_electron.launch`, stub only the native dialog, and exercise both readers after deleting import sources and relaunching. Save reader screenshots under `tests/e2e/screenshots/`. Run all four checks before committing behavior changes. No remote, push or PR is configured.

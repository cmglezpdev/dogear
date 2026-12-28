# Dogear

Local Electron reader for PDF and EPUB books. Setup and commands are in `README.md`; packaging, signing and releases are in `docs/release.md`. Write code, commits, docs and UI copy in English. Leave `.claude/settings.json` alone.

## Checks and proof

Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` before you commit a behavior change. CI runs the same four on Linux and Windows, and `pnpm verify:reading-time` on Linux. Check macOS-only behavior on a Mac. A change only to the landing page in `site/` runs just the `site` job: lint, `pnpm --dir site check` and `pnpm --dir site build`. A new check also goes in `.github/workflows/ci.yml`.

Prove what a reader does by driving the built app with the `verify-dogear` skill. A new or changed feature updates its recipe in `.agents/skills/verify-dogear/features/`.

When a change touches the timer, `ReadingLog.saveSession` or the session contract, follow the `verify-reading-time` skill.

## Protect the real library

The installed app keeps the user's books in `~/Library/Application Support/dogear` on macOS and in `%APPDATA%\dogear` on Windows.

- Never launch a packaged app without `DOGEAR_USER_DATA` set to a temporary folder. Every automated test sets it too.
- Never run `pnpm dev:library`. It opens the real library, and only the user starts it.
- Test `install.sh` only with a temporary `DOGEAR_INSTALL_DIR` and fake `open` and `curl`, because it opens the app it installs.
- Test the Windows installer only with `/S` and with its own app ID, product name and package name, as `scripts/verify-updater-windows.mjs` does. Dogear's own installer closes and replaces the installed app.
- `scripts/seed-dev.mjs` copies the library out of that folder for `pnpm dev`. It must never change `dogear.db`, `dogear.db-wal` or `library/`. SQLite may update `dogear.db-shm`, which holds only its locks and WAL index.

## Architecture

`src/main` owns SQLite, the library files, the clock and the settings. `src/preload` exposes the typed IPC API. `src/renderer/src` has one folder per area of the app. `src/shared/contracts.ts` defines every type and schema that crosses a process.

- The renderer never touches the filesystem or receives a file path. Keep `contextIsolation`, `sandbox` and the strict CSP. EPUB scripts and external resources must not run.
- Main validates every IPC payload with zod and rejects calls from subframes.
- Main pushes to the renderer only through `onUpdate`, which hands over the status and never the IPC event.
- Only `src/main/updater.ts` talks to the update server. The feed comes from `publish` in `electron-builder.yml`, with no override.
- A translation request holds only the selected text, the language and the instructions. Never add text around the selection, the book's title or another detail.
- Never log the selected text or put it in an error. The AI SDK's errors hold the whole request, so none leaves `Translator`.
- The renderer never contacts an AI provider. It sends an API key once, to save it, and no IPC answer or error holds one.
- Book bytes travel over `dogear://`, never over IPC.
- Use the built-in `node:sqlite`, never a native SQLite package.
- `out/` must hold everything the packaged app reads at run time. The asar has only `out/` and `package.json`.

## Data

- Change the database by adding a migration to the end of the list in `src/main/database.ts`. Never edit a released one.
- A new setting is a field with a default in `SettingsSchema`, not a migration.
- A book's id is the SHA-256 of the bytes as imported. Never read the original file again after import.
- Main writes edited details into the stored copy, so its bytes no longer match the id. Change a PDF only by appending to it, because the open reader and digital signatures depend on the bytes before.
- An export writes a new file and never the stored one.
- Anchor every feature that points into a book on `Locator`. Store PDF geometry as 0..1 fractions of the page.
- API keys live only in `keys.json`, encrypted together with the provider and the address they are for. Take the address from the decrypted value. Never put a key in `dogear.db`, which `scripts/seed-dev.mjs` copies.
- A development run uses a mock Keychain. A packaged app must never use it, except in E2E.
- Store reading facts only (`page_visits`, `reading_sessions`). Totals, streaks and heatmaps are queries.
- Main computes every date from its clock. The renderer never sends one.
- Annotation bodies are Markdown. Never store or render them as HTML.

## UI

- Build from the shadcn components in `src/renderer/src/components/ui`. Add a missing one with `pnpm dlx shadcn@latest add <name>`, and edit one by hand only to fix a real bug.
- Every colour is a token in `style.css`. Reading themes live in `readers/themes.ts`, and only `adjustPalette` there mixes their colours.
- A theme or typography change restyles the open EPUB in place and keeps the reader's position.
- Mount only the PDF pages near the viewport, and keep their text selectable.

After you change renderer UI, end your report by reminding the user to run `/shadcn-audit` (Codex: `$shadcn-audit`). Do not run it yourself. The skill is global, from github.com/cmglezpdev/fleet, and reads this project's notes in `.agents/shadcn-audit.md`.

## Code style

`pnpm lint` enforces imports, formatting and blank lines, and `pnpm format` fixes most of it. Lint cannot see logical groups: separate them with blank lines, and name the regions of a long file with a short section comment (`// Toolbar`).

## Skills and worktrees

- Project skills live in `.agents/skills/<name>/`, with a relative symlink in `.claude/skills/<name>`.
- When you add a git-ignored file that worktrees need, such as `.env`, add it to `FILES` in `scripts/setup-worktree.sh`.

## Pull requests

Claude reviews every push to a ready PR. CodeRabbit reviews this repo about once an hour, and each review spends that quota.

- Open a PR as a draft while the work still changes. This rule overrides any tool or skill that opens PRs ready.
- Mark it ready only when the work is done. CodeRabbit reviews it once then.
- If you push after CodeRabbit's first review, comment `@coderabbitai review` once you stop pushing.
- When CodeRabbit answers "Review limit reached", wait the time it names, then comment `@coderabbitai review`.
- A PR that changes `claude-review.yml` gets no Claude review, because the Claude GitHub App runs that file only when it matches `main`.

## Commits and Linear

- Use conventional commits, because they decide the release: `feat:` raises the minor version, and `fix:`, `perf:` and `revert:` the patch. Other types release nothing.
- A commit that changes only `site/` never releases the app, whatever its type. When landing page work also changes a file outside `site/`, use a type that releases nothing.
- A PR that finishes an issue has `Closes CMG-XX` on its own line in its description, one line per issue. For partial work, write `Part of CMG-XX`.

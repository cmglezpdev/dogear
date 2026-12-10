# Dogear

Dogear is a local desktop reader for PDF and EPUB books. Import a book, read it, and return to the page or passage where you stopped. The interface is in English and follows your system's light or dark theme.

## Install

On a Mac with Apple Silicon, run this in Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/cmglezpdev/dogear/main/install.sh | sh
```

The script downloads the latest release, checks its signature, installs it in `/Applications` and opens it. Run the same command to upgrade. It quits every running copy of Dogear first and keeps the old copy until the new one is in place. Your library stays where it is.

Dogear is self-signed and Apple has not notarized it, so macOS refuses to open a copy that a browser downloads. `curl` does not mark its downloads as quarantined, so the copy the script installs opens normally. See [docs/release.md](docs/release.md#install-a-release) to pick a version or another folder.

## Run

Requires Node 24 and pnpm 11. Electron 45.5.0 includes `node:sqlite`; no SQLite native addon is needed.

```sh
pnpm install
pnpm dev
```

Use **Import** to choose PDF or EPUB files, or drag files into the window. Dogear copies each book into its library, so moving or deleting the original does not affect reading. Importing identical bytes again keeps the existing book and progress.

The PDF reader has continuous scroll, selectable text, page jump, zoom and fit-width. Arrow Left/Right and Page Up/Down turn pages; Home/End jump to the first/last page; + and - change zoom. EPUB has previous/next, keyboard page turns and a table of contents in the right panel. Use the panel button to show or hide it.

## Build the app

`pnpm dist` builds a signed `Dogear.app` for Apple Silicon, with a dmg and a zip, in `dist/`. It needs a signing certificate first. The certificate is self-signed and the app is not notarized. See [docs/release.md](docs/release.md) for signing, checking a build and installing it. Merging the release-please version PR publishes the signed dmg and zip as a GitHub release.

## Test

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
```

The Electron tests build and launch the real app with temporary data folders. They stub the native import dialog, import original generated fixtures, delete their source copies, and verify PDF page and EPUB CFI restoration after quitting and relaunching. They also check selectable PDF text, EPUB navigation and a 500-page PDF with fewer than ten mounted canvases.

The marks tests drive real mouse selection and pointer drags to highlight, comment, place and drag sticky notes, draw, select, comment on and erase ink, select text starting on a stroke, jump from the panel and delete, then relaunch to check that everything persisted. Reader screenshots, with marks and the panel open, are saved to `tests/e2e/screenshots/` (`pdf-reader.png`, `epub-reader.png`, `pdf-marks.png`, `epub-marks.png`), the reader with the timer (`reader-timer.png`) and the statistics screen (`stats.png`). The page tracking, timer and statistics tests read the real database and relaunch the app on three consecutive days with `DOGEAR_NOW`. Regenerate the CC0 fixtures with `pnpm fixtures`. Run `pnpm verify:dev` to check the development window for console errors.

GitHub Actions runs these four commands on an Ubuntu runner for every pull request and every push to `main` (`.github/workflows/ci.yml`). A failed run uploads `test-results/` and the screenshots as an artifact.

## Local data

The main process owns `<userData>/dogear.db` and `<userData>/library/<SHA-256>/book.pdf` or `book.epub`. On macOS the default data folder is `~/Library/Application Support/dogear`. Electron uses the platform's application-data folder on Windows and Linux. `pnpm dev` and other unpackaged runs do not use it: they keep their data in `.dogear-dev/` in the checkout (git-ignored, one library per checkout or worktree, empty at first), so a development build can never migrate the library of an installed app. Set an absolute `DOGEAR_USER_DATA` path to use a different library; it wins over both.

SQLite migrations use `PRAGMA user_version`. PDF locations store a 1-based page; EPUB locations store a CFI. Progress is a separate fraction from 0 to 1. Writes debounce for 250 ms and flush when returning to the library, opening another book, or quitting normally. A forced process kill can lose the last 250 ms of reading.

Book bytes travel over the private `dogear://book/<id>` protocol with byte-range support. The sandboxed renderer has no filesystem access. Dogear makes no network requests in the built app and has no account or sync service.

## Notes and marks

Select text in a PDF or EPUB to highlight it in one of four colours, and add a comment if you like. Click an existing highlight to change its colour, edit its comment or delete it. **Sticky note** pins a note to a PDF point or an EPUB position. Drag a PDF sticky note to move it within its page, or click it to open its comment. In PDFs, **Pen** draws freehand ink in the chosen colour, **Eraser** removes whole strokes and the undo button removes the last stroke. Ink is stored as 0..1 page fractions, so it keeps its place when you zoom or scroll pages out of view. With no tool active, click ink to select it and open its comment. Delete or Backspace in the reader removes the selected ink, and Escape deselects. Text selection can start on a stroke. EPUBs have no pen.

The right panel has two tabs. **Notes** lists every mark in reading order with a colour filter, in-place comment editing, delete, and a jump that briefly flashes the mark. **Contents** holds the PDF page hint or the EPUB table of contents. The library shows a note count on each book. Every edit is saved immediately in the local database.

## Timer and statistics

A small control in the bottom-left corner of the reader runs a timer for the open book. **Stopwatch** counts up; **Countdown** counts down from 15, 25, 30 or 45 minutes or a custom number of minutes (decimals allowed, from 0.05). Pause, resume and stop at any time. When a countdown ends it stops itself, plays no sound and shows **Time's up**, with the option to keep reading on a stopwatch. Time is saved about every 15 seconds and when you pause, stop, leave the reader or quit, so a crash loses at most 15 seconds. Elapsed time comes from timestamps, so it stays right while the window is in the background.

A page counts as read after it has been the current page for about 3 seconds, with or without the timer. Jumping with go-to-page or the table of contents does not count the pages skipped. An EPUB has no fixed pages, so Dogear counts Foliate's reading positions, which are approximate.

**Statistics** in the library header opens the statistics screen: a heatmap of the last 53 weeks (switch between pages and minutes, hover a day for its detail), your current and longest streak, totals for today, the last 7 days and all time, and a list of books with progress, pages read, time and last read date. A day counts for the streak when it has a page read or saved time; the current streak is still alive when the last such day was yesterday. Each library card shows the time spent on the book. Saved reading time uses whole minutes, with `<1 min` for a positive duration under a minute; the running timer keeps its seconds.

Dogear stores only the raw facts (`page_visits` and `reading_sessions`) and computes every statistic from them. Tests can set the app's clock with `DOGEAR_NOW=2026-03-10T09:00:00`, which makes the app start at that local time and then keep running.

Accounts, sync, MCP, search and in-app updates are outside the current scope.

# Dogear

Dogear is a local desktop reader for PDF and EPUB books. Import a book, read it, and return to the page or passage where you stopped. The interface is in Spanish and follows your system's light or dark theme.

## Run

Requires Node 24 and pnpm 11. Electron 45.5.0 includes `node:sqlite`; no SQLite native addon is needed.

```sh
pnpm install
pnpm dev
```

Use **Importar** to choose PDF or EPUB files, or drag files into the window. Dogear copies each book into its library, so moving or deleting the original does not affect reading. Importing identical bytes again keeps the existing book and progress.

The PDF reader has continuous scroll, selectable text, page jump, zoom and fit-width. Arrow Left/Right and Page Up/Down turn pages; Home/End jump to the first/last page; + and - change zoom. EPUB has previous/next, keyboard page turns and a table of contents in the right panel. Use the panel button to show or hide it.

## Test

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
```

The Electron tests build and launch the real app with temporary data folders. They stub the native import dialog, import original generated fixtures, delete their source copies, and verify PDF page and EPUB CFI restoration after quitting and relaunching. They also check selectable PDF text, EPUB navigation and a 500-page PDF with fewer than ten mounted canvases.

Reader screenshots are saved to `tests/e2e/screenshots/pdf-reader.png` and `tests/e2e/screenshots/epub-reader.png`. Regenerate the CC0 fixtures with `pnpm fixtures`. Run `pnpm verify:dev` to check the development window for console errors.

## Local data

The main process owns `<userData>/dogear.db` and `<userData>/library/<SHA-256>/book.pdf` or `book.epub`. On macOS the default data folder is `~/Library/Application Support/dogear`. Electron uses the platform's application-data folder on Windows and Linux. Set an absolute `DOGEAR_USER_DATA` path to use a different library.

SQLite migrations use `PRAGMA user_version`. PDF locations store a 1-based page; EPUB locations store a CFI. Progress is a separate fraction from 0 to 1. Writes debounce for 250 ms and flush when returning to the library, opening another book, or quitting normally. A forced process kill can lose the last 250 ms of reading.

Book bytes travel over the private `dogear://book/<id>` protocol with byte-range support. The sandboxed renderer has no filesystem access. Dogear makes no network requests in the built app and has no account or sync service.

This milestone includes reading and progress. Annotations, notes, ink, reading statistics, MCP, vector search, installers and updates are outside its scope. The right panel reserves a place for future notes.

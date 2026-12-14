# Dogear

Dogear is a local desktop reader for PDF and EPUB books. Import a book, read it, and return to the page or passage where you stopped.

- Highlight text, add comments and sticky notes, and draw on PDFs.
- Export a book as a new PDF or EPUB that carries your highlights, notes and drawings.
- Time your reading with a stopwatch or a countdown.
- Start, pause and complete the timer from the keyboard, with shortcuts you can change.
- See your streaks, pages and minutes per day, and totals per book.
- Choose an app colour and a reading theme, and set the font and spacing of EPUBs.

## Install

On a Mac with Apple Silicon, run this in Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/cmglezpdev/dogear/main/install.sh | sh
```

The script downloads the latest release, checks its signature, installs it in `/Applications` and opens it. Run the same command to upgrade. It quits every running copy first, and your library stays where it is.

Dogear is self-signed and not notarized by Apple, so macOS refuses to open a copy that a browser downloads. A copy that the script installs opens normally. See [releases and installation](docs/release.md#install-a-release) to pick a version or another folder.

## Privacy

Your books, notes and reading history stay on your Mac, in `~/Library/Application Support/dogear`. Dogear has no account or sync, and the app makes no network requests.

## Develop

Use the Node.js version in `.node-version` and the pnpm version in `packageManager`.

```sh
pnpm install
pnpm dev
```

`pnpm dev` keeps its library in `.dogear-dev/` in the checkout, so your changes there never reach the installed app.

The first run copies the installed app's database and books into that folder. The database holds your notes, reading history and settings. On APFS the book files are clones, so they take no extra disk space. Delete `.dogear-dev/` to copy again. Without an installed library, `pnpm dev` starts with an empty one.

Set `DOGEAR_USER_DATA` to an absolute path to use another folder. Nothing is copied there.

Run the checks:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
```

`pnpm format` fixes what `pnpm lint` can fix. `pnpm test:e2e` builds the app, runs it with invisible windows and temporary data, and saves screenshots to `tests/e2e/screenshots/`. Set `DOGEAR_E2E_VISIBLE=1` to watch it.

| Command | What it does |
| --- | --- |
| `pnpm verify:dev` | Starts the development app and checks for renderer errors |
| `pnpm verify:reading-time` | Checks the timer over every sequence of actions up to a bound |
| `pnpm fixtures` | Regenerates the PDF and EPUB test books |
| `pnpm icons` | Regenerates the app icon from `design/icons/icon.html` |
| `pnpm dist` | Builds the signed app, dmg and zip ([signing and releases](docs/release.md)) |

The [feature map](.agents/skills/verify-dogear/features/README.md) lists what a reader can do in the app and how to drive each feature.

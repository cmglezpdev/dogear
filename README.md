# Dogear

Dogear is a local desktop reader for PDF and EPUB books. Import a book, read it, and return to the page or passage where you stopped.

- Correct a book's title, author and other details, in Dogear and in its copy of the file.
- Highlight text, add comments and sticky notes, and draw on PDFs.
- Translate the text you select with an AI model, using your own API key or a model that runs on your computer.
- Export a book as a new PDF or EPUB that carries your highlights, notes and drawings.
- Time your reading with a stopwatch or a countdown.
- Start, pause and complete the timer from the keyboard, with shortcuts you can change.
- See your streaks, pages and minutes per day, and totals per book.
- Choose an app colour and a reading theme, and set the font and spacing of EPUBs.

## Install

### macOS

On a Mac with Apple Silicon, run this in Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/cmglezpdev/dogear/main/install.sh | sh
```

The script downloads the latest release, checks its signature, installs it in `/Applications` and opens it. Your library stays where it is.

Dogear is self-signed and not notarized by Apple, so macOS refuses to open a copy that a browser downloads. A copy that the script installs opens normally. See [releases and installation](docs/release.md#install-a-release) to pick a version or another folder.

### Windows

On 64-bit Windows with an Intel or AMD processor:

1. Download `Dogear-<version>-x64-setup.exe` from the [latest release](https://github.com/cmglezpdev/dogear/releases/latest).
2. Open it. Dogear is not signed, so Windows shows **Windows protected your PC**. Choose **More info**, then **Run anyway**.

The installer puts Dogear in your user folder, adds shortcuts to the desktop and the Start menu, and opens it. You need no administrator rights. When you uninstall Dogear in Windows Settings, your library stays in `%APPDATA%\dogear`. Delete that folder to remove it too.

### Update

You update from the app. It looks for a new version when you use it, at most once an hour. When it finds one, **Update available** appears in the library. Choose it to read what changed, then **Download update** and **Restart to update**. You can also ignore it, or check from **Settings**.

Version 0.1.0 for macOS has no updater, so run the install command once to upgrade it. The command upgrades any other version too, and it quits every running copy first.

## Privacy

Your books, notes and reading history stay on your computer, in `~/Library/Application Support/dogear` on macOS and in `%APPDATA%\dogear` on Windows. Dogear has no account or sync. It contacts only these services, and each one sees your IP address, as any website does:

- **GitHub**, to look for a new version and to download it when you ask. Dogear sends it nothing about you, your books or your reading.
- **The AI provider you choose** in Settings. When you save its API key, Dogear sends it the key, to check that it works. When Settings shows a provider with a saved key, Dogear also asks it for its list of models. OpenAI, Anthropic and a custom provider need the key for that. Vercel AI Gateway and OpenRouter get the request without it. When you choose **Translate**, Dogear sends it the key, the text you selected, the language you want and the instruction to translate. It sends no other text of the book, and not the title. Nothing is sent before you choose **Translate**. What the provider keeps depends on its own terms. Dogear asks OpenAI not to store the text.

With **Local** chosen instead, Dogear contacts only your own computer. It looks for [Ollama](https://ollama.com) and [LM Studio](https://lmstudio.ai) at their usual addresses, `127.0.0.1:11434` and `127.0.0.1:1234`, and lists the models you downloaded there. It leaves out the models that Ollama runs in its cloud. LM Studio can run a model on another of your devices if you set up LM Link.

Dogear encrypts your API keys and never shows them again, except for the last four characters. On macOS the encryption key is in the Keychain. On Windows it is protected for your Windows account. **Remove** in Settings deletes an API key from your computer.

## Develop

You can develop on macOS, Linux or Windows. Use the Node.js version in `.node-version` and the pnpm version in `packageManager`.

```sh
pnpm install
pnpm dev
```

`pnpm dev` keeps its library in `.dogear-dev/` in the checkout, so your changes there never reach the installed app.

The first run copies the installed app's database and books into that folder. It takes them from `~/Library/Application Support/dogear`, or from `%APPDATA%\dogear` on Windows. The database holds your notes, reading history and settings. On APFS the book files are clones, so they take no extra disk space. Delete `.dogear-dev/` to copy again. Without an installed library, `pnpm dev` starts with an empty one.

Set `DOGEAR_USER_DATA` to an absolute path to use another folder. Nothing is copied there.

On Windows, Git checks out the links in `.claude/skills` as text files, so Claude Code does not find the project skills. To get real links, turn on Developer Mode in Windows, run `git config core.symlinks true`, delete `.claude/skills` and run `git checkout .claude/skills`.

`pnpm dev:library` opens the installed app's own library instead of a copy, so everything you do there is kept. Quit the installed app first. If the checkout has a newer database migration than the installed app, that app cannot open the library again until you install a release with the same migration.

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
| `pnpm verify:updater` | Builds test versions and checks which updates the app installs and refuses (macOS and Windows) |
| `pnpm fixtures` | Regenerates the PDF and EPUB test books |
| `pnpm icons` | Regenerates the app icon from `design/icons/icon.html` |
| `pnpm dist` | Builds the signed app, dmg and zip on macOS, or the installer on Windows ([signing and releases](docs/release.md)) |

The landing page, [dogear.cmglezp.dev](https://dogear.cmglezp.dev), is in `site/`. It is a separate pnpm project with its own lockfile. Run `pnpm --dir site install`, then `pnpm --dir site dev`. Its checks are `pnpm --dir site check` and `pnpm --dir site build`. `pnpm --dir site images` redraws the favicons and the link preview, `site/public/og.png`. Vercel deploys the page only when `site/` changes (`site/scripts/vercel-ignore.sh`).

The [feature map](.agents/skills/verify-dogear/features/README.md) lists what a reader can do in the app and how to drive each feature.

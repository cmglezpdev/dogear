# Updates

The `Updates` section of the Settings page shows the installed version, one status line and one button. The reader checks for a new version, reads its release notes, downloads it, and restarts to install it. While there is an update, the library shows a button that opens the same steps in a popover.

## Sub-features

- `updates-off` says why updates are off and disables `Check for updates`.
- `updates-check` checks for a new version and says when it last checked.
- `updates-notes` shows the new version and its release notes before the download.
- `updates-download` downloads the update and shows how much has arrived.
- `updates-restart` restarts into the new version.
- `updates-error` says what went wrong and offers `Try again`.
- `updates-popover` opens from a button in the library named `Update available`, `Downloading update`, `Update ready`, `Installing update` or `Update failed`. It shows the notes before the download and closes without updating.

## How to get to it (user POV)

- In the library, choose the gear icon (`Settings`) and scroll to `Updates`.
- When an update waits, choose the button between `Import` and `Settings` in the library's top bar. Choose it again, press Escape or click elsewhere to close the popover.
- Open the [About](./about.md) page from Settings. It shows the same status, notes and button.
- Dogear also checks by itself when its window gets the focus, at most once an hour.

## Driving it with control-dogear

Preconditions:

- The library is visible.
- `dg` drives a development build, where updates are off. The other states need a status sent from main, as `tests/e2e/updates.spec.ts` does.

- **Updates are off.** Run `dg click --role button --name Settings --exact`, then `dg wait --role heading --name Updates`. `dg get --css "section[aria-label=Updates]"` has the version from `package.json` and `Updates are off in a development build.` Run `dg snapshot --path updates/00-off.aria.yml`: `Check for updates` is disabled. Run `dg screenshot --path updates/00-off.png`.
- **No button in the library.** Run `dg click --role button --name Library`, then `dg snapshot --path updates/01-library.aria.yml`. The top bar has `Statistics`, `Import`, `Settings` and `Appearance` only.
- **Every other state.** Run `pnpm build && pnpm exec playwright test updates`. It sends each status from main to the window and checks the text, the button and the progress. It writes `settings-update.png` and `library-update.png` to `tests/e2e/screenshots/`. This proves what the page shows, not that an update installs.
- **No errors.** Run `dg errors`.

## Gotchas

- A check, a download and the restart need a packaged app, and on macOS a signed one. `pnpm verify:updater` proves them with isolated builds on macOS and on Windows. Each system installs updates in its own way, so run it on the one you changed. Report them as not verified when you only drove the development build.
- Never test an install with the copy in `/Applications` or `%LOCALAPPDATA%\Programs\dogear`, and never start a packaged app without `DOGEAR_USER_DATA`.
- The automatic check never runs in the harness. A window that takes the focus, as with `dg launch --visible`, asks for it, but updates are off in a development build.
- A failed check shows only in Settings and on the About page, so a reader who is offline sees nothing in the library. A failed download shows in all three, except a 404: a newer release replaced the one being downloaded, so Dogear checks again, and the error shows only in Settings and on About.

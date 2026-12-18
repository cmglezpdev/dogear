# About

A page that opens from Settings. It shows the app icon, the version with its build date, the update status with its one button, and links to the project and its author. The update part shows the same text, release notes and button as [Updates](./updates.md).

## Sub-features

- `about-row` shows the version in the last section of Settings and opens the page.
- `about-back` goes back to Settings, and from there to the library.
- `about-version` shows the installed version and the day it was built, in UTC.
- `about-update` shows the update status, the release notes while an update is known, and the button of that step.
- `about-links` opens the source code, the bug tracker or an author link in the reader's browser, and `Email` in the mail app.

## How to get to it (user POV)

- In the library, choose the gear icon (`Settings`), scroll to `About` and choose `About Dogear`.
- Choose `Settings` in the top bar to go back.

## Driving it with control-dogear

Preconditions:

- The library is visible.
- `dg` drives a development build, where updates are off. The other states need a status sent from main, as `tests/e2e/about.spec.ts` does.

- **The row in Settings.** Run `dg click --role button --name Settings --exact`, then `dg wait --role button --name "About Dogear"`. `dg get --css "section[aria-label=About]"` has `Dogear` and `Version <version> · <build date>`, with the version from `package.json`.
- **Open.** Run `dg click --role button --name "About Dogear"`, `dg wait --role heading --name Dogear --nth 0`, then `dg snapshot --path about/00-page.aria.yml`. The top bar has the button `Settings` and the title `About`. The page has the same version line, `Updates are off in a development build.`, and a disabled `Check for updates`. Run `dg screenshot --path about/00-page.png` and check that the app icon shows.
- **The links.** In the same snapshot, `Dogear` lists `Source code` and `Report a bug`, and `Author` lists `GitHub`, `LinkedIn`, `X`, `Portfolio` and `Email`, each with its address. Do not click them. See Gotchas.
- **Go back.** Run `dg click --role button --name Settings --exact`, then `dg wait --role heading --name Settings`. Run `dg click --role button --name Library`, then `dg wait --role heading --name "Your library"`.
- **Update states and link clicks.** Run `pnpm build && pnpm exec playwright test about`. It sends statuses from main to the window, and clicks every link with the system call replaced, so nothing opens. It writes `about.png` to `tests/e2e/screenshots/`.
- **No errors.** Run `dg errors`.

## Gotchas

- A real click on a link opens the browser or the mail app of the person at this computer. Never click one with `dg`. Report that the system opens the address as not verified.
- `Settings` is the gear icon in the library and the back button on About. Both need `--exact`.
- The build date is the day of `pnpm build` in UTC, so it can differ from the local day.

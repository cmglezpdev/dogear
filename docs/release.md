# Build and release Dogear

`pnpm dist` builds the project and packages it for the system it runs on.

On macOS it packages for Apple Silicon only. It writes:

- `dist/mac-arm64/Dogear.app`
- `dist/Dogear-<version>-arm64.dmg`
- `dist/Dogear-<version>-arm64.zip`
- `dist/latest-mac.yml`, the update feed: the version, the size and SHA-512 of the zip, and the release notes

The macOS build signs the app, so create the signing certificate first (see below).

On Windows it packages for x64 only. It writes:

- `dist/win-unpacked/Dogear.exe`
- `dist/Dogear-<version>-x64-setup.exe`, the installer
- `dist/latest.yml`, the update feed: the version, the SHA-512 of the installer, and the release notes

electron-vite bundles the dependencies of main and the preload into `out/`, so `app.asar` holds only `out/` and `package.json`, with no `node_modules`. On macOS electron-builder still writes a `.blockmap` next to the dmg and the zip; nothing reads them.

## Signing

The Windows installer is not signed, because Dogear has no code signing certificate that Windows trusts. SmartScreen warns the reader before the installer runs, and Smart App Control blocks it where it is on. Updates have [their own signature](#sign-windows-updates), which only Dogear checks. The rest of this section, up to there, is about macOS.

Dogear has no Apple Developer ID. It is signed with a self-signed certificate called `Dogear Self-Signed`. Its designated requirement is `identifier "io.github.cmglezpdev.dogear" and certificate leaf = H"<certificate hash>"`, which stays the same from one build to the next, so macOS treats every build as the same app. An ad-hoc signed build has a requirement made from its own hash instead, which changes with every build.

electron-builder signs only with certificates that macOS trusts, so `electron-builder.yml` turns its signing off and the `afterPack` hook `scripts/sign-mac.mjs` signs instead. The hook creates a temporary keychain, imports the certificate, and puts the keychain on the user's keychain search list, because `codesign` on macOS 26 finds an identity only there. It then signs the app, checks it with `codesign --verify --deep --strict`, and deletes the keychain, which also takes it off the search list. It never touches the login keychain.

The certificate is self-signed, so Gatekeeper does not trust it, and the app is not notarized. A copy that a browser downloads is quarantined, and macOS refuses to open it. Remove the quarantine flag to open it:

```sh
xattr -dr com.apple.quarantine /Applications/Dogear.app
```

A copy that you build yourself, or that curl downloads, has no quarantine flag and opens.

### Create the certificate once

```sh
scripts/create-signing-cert.sh
```

It writes `certificate.p12` and `password` to `~/.config/dogear-signing`, to the folder in `$DOGEAR_SIGNING_DIR`, or to a folder given as its first argument. It refuses to overwrite an existing certificate.

`install.sh` pins the SHA-1 that the script prints, and a release build at a tag fails when its certificate is not the pinned one. If you ever replace the certificate, update `certificate=` in `install.sh` and both repository secrets.

Back up both files in a password manager. A build signed with a new certificate has a different designated requirement, so macOS no longer treats it as the same app. To restore the certificate on another Mac, put both files back in `~/.config/dogear-signing` with mode `600`.

`pnpm dist` reads the certificate from `$DOGEAR_SIGNING_DIR` when it is set:

```sh
DOGEAR_SIGNING_DIR=/path/to/signing pnpm dist
```

### Check a build

```sh
codesign --verify --deep --strict dist/mac-arm64/Dogear.app
codesign -d -r- dist/mac-arm64/Dogear.app
```

The second command must print `certificate leaf = H"…"` and no `cdhash`.

### Sign Windows updates

An Ed25519 key signs `latest.yml`, and the app refuses to download an update without a valid signature. The signature covers the version and the SHA-512 of the installer. The app trusts one public key, `updatePublicKey` in `package.json`, which electron-builder packs into the app.

The key was created once with this command, which never replaces an existing key:

```sh
node scripts/create-update-key.mjs
```

It writes `update-key.pem` to `~/.config/dogear-signing`, to the folder in `$DOGEAR_SIGNING_DIR`, or to a folder given as its first argument, and prints the public key. Back up the file in a password manager, and save it as a repository secret:

```sh
gh secret set DOGEAR_UPDATE_KEY < ~/.config/dogear-signing/update-key.pem
```

If you lose the key or it leaks, create another one and update `updatePublicKey` and the secret. Installed copies refuse every update signed with the new key, so every Windows user must then download the installer once.

`release.yml` signs the feed. `pnpm dist` does not, so a local build needs no key. To sign its feed by hand:

```sh
DOGEAR_UPDATE_KEY="$(cat ~/.config/dogear-signing/update-key.pem)" node scripts/sign-update.mjs dist/latest.yml
```

The script fails when the key does not match `updatePublicKey`.

### Test the packaged app

The E2E tests launch a packaged binary when `DOGEAR_E2E_APP` names its executable. `pnpm test:e2e` builds the project first, so call Playwright directly:

```sh
DOGEAR_E2E_APP="$PWD/dist/mac-arm64/Dogear.app/Contents/MacOS/Dogear" \
	pnpm exec playwright test tests/e2e/app.spec.ts
```

On Windows, run it in Git Bash with `DOGEAR_E2E_APP="$(pwd -W)/dist/win-unpacked/Dogear.exe"`. Leave out the spec path to run every E2E test against the packaged app. Each test uses its own temporary `DOGEAR_USER_DATA`. Do not launch the packaged app by hand without `DOGEAR_USER_DATA` unless you mean to open your real library.

## Publish a release

release-please reads the conventional commits on `main`. Before 1.0, a `feat:` commit raises the minor version, and a `fix:`, `perf:` or `revert:` commit raises the patch version. Other types, such as `chore:`, `docs:`, `refactor:` and `ci:`, alone make no release. The first release is 0.1.0 (`initial-version` in `release-please-config.json`, with `0.0.0` in `.release-please-manifest.json`).

1. Merge changes into `main`. `.github/workflows/release-please.yml` opens or updates a version PR that sets the version in `package.json` and `.release-please-manifest.json` and adds the notes to `CHANGELOG.md`.
2. Wait for the `check` status on the version PR. The `main` ruleset requires `check`, and GitHub starts no workflow for a PR that `GITHUB_TOKEN` opened. The release-please workflow therefore dispatches `ci.yml` on the PR's branch each time it opens or updates the PR. GitHub does not count a dispatched run for a PR, so the run's `report` job posts the `check` commit status, which passes only when the `check`, `windows`, `site` and `updater` jobs all pass. If the status never appears, close and reopen the PR to start CI.
3. Merge the version PR. release-please creates the `v<version>` tag and a draft GitHub release. A tag that `GITHUB_TOKEN` pushes starts no workflow either, so the release-please workflow dispatches `release.yml` at the tag.
4. `release.yml` checks that the tag is `v` plus the version in `package.json`. It builds on `macos-26`, signs the app, and checks the signature and the `certificate leaf` requirement. It then runs `tests/e2e/app.spec.ts` and `tests/e2e/epub.spec.ts` against the packaged app. The `windows` job checks the tag too. It builds the installer on `windows-2025`, signs `latest.yml`, and runs the same two specs against the packaged app. It then installs the app, reads a PDF in it, uninstalls it, and checks that the library stays. When both jobs pass, the `publish` job uploads `Dogear-<version>-arm64.dmg`, `Dogear-<version>-arm64.zip`, `latest-mac.yml`, `Dogear-<version>-x64-setup.exe` and `latest.yml` to the draft release and publishes it. The feeds must be there first, because installed apps read them from the newest published release.

The macOS build reads two repository secrets, both made from the certificate in `~/.config/dogear-signing`:

- `DOGEAR_SIGNING_CERTIFICATE`: the base64 of `certificate.p12`, from `base64 -i certificate.p12`.
- `DOGEAR_SIGNING_PASSWORD`: the contents of `password`.

The workflow writes them with private permissions to `$RUNNER_TEMP/dogear-signing`, passes that folder as `DOGEAR_SIGNING_DIR`, and removes it after the build, even when the build fails. When a secret is empty, the build stops with an error.

The Windows build reads a third secret, `DOGEAR_UPDATE_KEY`, the contents of `update-key.pem`. Only the step that signs the feed gets it. When it is empty or not the key that the app trusts, that step fails and nothing is published for either system.

If the build at a tag fails for a reason outside the code, such as a missing secret or a runner failure, fix that and run the build again at the same tag:

```sh
gh workflow run release.yml --ref v0.1.0
```

The run builds the code at the tag, so a fix in the code ships in the next version. A rerun never touches a release that is already published. When the release is still a draft, the rerun replaces those five files and publishes it.

A PR that changes a release file runs `release.yml` with a throwaway certificate from `scripts/create-signing-cert.sh`. It builds, checks and tests the app, and keeps the files as the `macos-arm64` and `windows-x64` workflow artifacts. It never reads the signing secrets and publishes nothing. A manual run at a branch does the same.

## How the app updates itself

The app reads its feed, `latest-mac.yml` on macOS and `latest.yml` on Windows, from `https://github.com/cmglezpdev/dogear/releases/latest/download/`. The address comes from `publish` in `electron-builder.yml`, which electron-builder copies to `app-update.yml` in the app's resources. GitHub answers for the newest published release, so a draft is invisible. A 404 counts as "no update".

`src/main/updater.ts` checks when a window gets the focus, at most once an hour, and when the reader asks. It downloads and installs only when the reader asks. Updates are off in a development build.

### On macOS

1. **Download update** makes electron-updater download the zip to `~/Library/Caches/dogear-updater` and compare it with the SHA-512 in `latest-mac.yml`.
2. electron-updater hands the zip to Squirrel, the updater inside Electron. Squirrel unpacks it and checks its signature against the designated requirement of the running app: the same bundle ID and the same certificate. `ElectronSquirrelPreventDowngrades` in `Info.plist` makes it also refuse an older version.
3. **Restart to update** closes the window, saves the reading position and the running session, replaces the app and opens it again. After step 2, an ordinary quit also installs the update, but does not open the app again.

The SHA-512 only finds a damaged download, because it comes from the same release as the zip. The signature is what stops an update that someone else built. An update signed with a new certificate is refused too, so after a certificate change every user must run `install.sh` once.

Updates are off in a copy that Dogear cannot replace: one that macOS runs from a read-only location, or one in a folder that the user cannot write to.

Version 0.1.0 has no updater. Its users run `install.sh` once to get a version that has one.

### On Windows

1. **Download update** checks the signature of `latest.yml` against the public key in the app. electron-updater then downloads the installer to `%LOCALAPPDATA%\dogear-updater` and compares it with the SHA-512 in `latest.yml`.
2. **Restart to update** quits the app, which saves the reading position and the running session. When the database is closed, the app starts the installer. The installer replaces the app without a window and opens it again. After step 1, an ordinary quit also installs the update, but does not open the app again.

The signature stops an update that someone else built, even if they can replace the files of a release. As on macOS, it does not stop someone who can run `release.yml` on their own code, because the workflow has the key. It covers the version, so nobody can offer an old installer as a new one. It does not cover the release notes, which the app shows as plain text. It does not protect the first install either: a browser checks only that the download comes from GitHub.

### Prove the updater

`pnpm verify:updater` takes a few minutes. It builds test versions, serves them on localhost, and follows each update through the window. On both systems it checks that the app:

- installs an update, and reopens on the same library
- installs a downloaded update on an ordinary quit, and stays closed
- refuses a damaged download
- refuses an update signed with another certificate or key
- refuses an older signed build that claims a newer version

It signs the test versions with throwaway certificates and keys. On Windows it installs them with their own installer. It also checks that a timer that runs when the app quits is saved, and that uninstalling removes everything but the library.

The test versions have their own app ID, name and data folder, so they never touch the installed Dogear or its library. On Windows the installer opens the updated test version, which can show its window for a few seconds. The `updater` job in `.github/workflows/ci.yml` runs the same command on both systems on every PR that changes the app.

### Release notes

`scripts/release-notes.mjs <version>` prints that version's section of `CHANGELOG.md` without links, hashes or scopes. `release.yml` puts the result in both feeds, and the app shows it as plain text. A pull request build uses a placeholder. To build with notes:

```sh
node scripts/release-notes.mjs 0.1.0 > /tmp/dogear-notes.md
pnpm dist -c.releaseInfo.releaseNotesFile=/tmp/dogear-notes.md
```

## Install a release

On Windows, download `Dogear-<version>-x64-setup.exe` from the release and open it. On macOS, run:

```sh
curl -fsSL https://raw.githubusercontent.com/cmglezpdev/dogear/main/install.sh | sh
```

`install.sh` supports macOS on Apple Silicon, including shells under Rosetta. It finds the latest version from the redirect of `/releases/latest`, downloads `Dogear-<version>-arm64.zip` with `curl`, unpacks it with `ditto` and checks it with `codesign --verify --deep --strict` against the bundle ID and the SHA-1 of the `Dogear Self-Signed` certificate, which the script pins. A copy signed with any other certificate is refused. macOS does not check who signed a curl download, so the script is the only check. It stages the new copy next to the install folder, asks every running copy with the bundle ID `io.github.cmglezpdev.dogear` to quit, swaps the two copies with renames and opens the new one. If any step fails or you interrupt it, the previous copy stays. Run it again to upgrade or to finish an interrupted install.

It installs in `/Applications` by default. Set `DOGEAR_INSTALL_DIR` to use another folder and `DOGEAR_VERSION` to pick a version. A leading `v` is optional:

```sh
curl -fsSL https://raw.githubusercontent.com/cmglezpdev/dogear/main/install.sh | \
	DOGEAR_INSTALL_DIR="$HOME/Applications" DOGEAR_VERSION=0.1.0 sh
```

The install workflow (`.github/workflows/install.yml`) builds a signed zip with a throwaway certificate and serves it through a fake `curl`. On a macOS runner it installs the app, checks that it opens, upgrades it while it runs, and replaces a renamed copy running from another folder. It needs no published release and no signing secrets.

## Install a local build

On Windows, run `dist/Dogear-<version>-x64-setup.exe`. It installs Dogear for your Windows account in `%LOCALAPPDATA%\Programs\dogear`, without administrator rights, and opens it. The library is in `%APPDATA%\dogear`. Uninstalling Dogear in Windows Settings removes the app and the downloaded updates, and keeps the library.

On macOS, mount the dmg and drag `Dogear.app` to `/Applications`, or copy it:

```sh
ditto dist/mac-arm64/Dogear.app /Applications/Dogear.app
```

The installed app keeps its library in `~/Library/Application Support/dogear`. `pnpm dev` used that folder until development runs moved to `.dogear-dev/`, so the books you imported before then are already there.

# Build and release Dogear for macOS

`pnpm dist` builds the project and packages it for Apple Silicon only. It writes:

- `dist/mac-arm64/Dogear.app`
- `dist/Dogear-<version>-arm64.dmg`
- `dist/Dogear-<version>-arm64.zip`

The build signs the app, so create the signing certificate first (see below). electron-vite bundles the dependencies of main and the preload into `out/`, so `app.asar` holds only `out/` and `package.json`, with no `node_modules`. Dogear has no updater, so the build writes no update feed. electron-builder still writes a `.blockmap` next to the dmg and the zip; nothing reads them.

## Signing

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

### Test the packaged app

The E2E tests launch a packaged binary when `DOGEAR_E2E_APP` names its executable. `pnpm test:e2e` builds the project first, so call Playwright directly:

```sh
DOGEAR_E2E_APP="$PWD/dist/mac-arm64/Dogear.app/Contents/MacOS/Dogear" \
	pnpm exec playwright test tests/e2e/app.spec.ts
```

Leave out the spec path to run every E2E test against the packaged app. Each test uses its own temporary `DOGEAR_USER_DATA`. Do not launch the packaged app by hand without `DOGEAR_USER_DATA` unless you mean to open your real library.

## Publish a release

release-please reads the conventional commits on `main`. Before 1.0, a `feat:` commit raises the minor version, and a `fix:`, `perf:` or `revert:` commit raises the patch version. Other types, such as `chore:`, `docs:`, `refactor:` and `ci:`, alone make no release. The first release is 0.1.0 (`initial-version` in `release-please-config.json`, with `0.0.0` in `.release-please-manifest.json`).

1. Merge changes into `main`. `.github/workflows/release-please.yml` opens or updates a version PR that sets the version in `package.json` and `.release-please-manifest.json` and adds the notes to `CHANGELOG.md`.
2. Wait for the `check` status on the version PR. The `main` ruleset requires `check`, and GitHub starts no workflow for a PR that `GITHUB_TOKEN` opened. The release-please workflow therefore dispatches `ci.yml` on the PR's branch each time it opens or updates the PR. GitHub does not count a dispatched run for a PR, so the run's `report` job posts its result as the `check` commit status. If the status never appears, close and reopen the PR to start CI.
3. Merge the version PR. release-please creates the `v<version>` tag and a draft GitHub release. A tag that `GITHUB_TOKEN` pushes starts no workflow either, so the release-please workflow dispatches `release.yml` at the tag.
4. `release.yml` checks that the tag is `v` plus the version in `package.json`. It builds on `macos-26`, signs the app, and checks the signature and the `certificate leaf` requirement. It then runs `tests/e2e/app.spec.ts` and `tests/e2e/epub.spec.ts` against the packaged app. Last, it uploads `Dogear-<version>-arm64.dmg` and `Dogear-<version>-arm64.zip` to the draft release and publishes it.

The release build reads two repository secrets, both made from the certificate in `~/.config/dogear-signing`:

- `DOGEAR_SIGNING_CERTIFICATE`: the base64 of `certificate.p12`, from `base64 -i certificate.p12`.
- `DOGEAR_SIGNING_PASSWORD`: the contents of `password`.

The workflow writes them with private permissions to `$RUNNER_TEMP/dogear-signing`, passes that folder as `DOGEAR_SIGNING_DIR`, and removes it after the build, even when the build fails. When a secret is empty, the build stops with an error.

If the build at a tag fails for a reason outside the code, such as a missing secret or a runner failure, fix that and run the build again at the same tag:

```sh
gh workflow run release.yml --ref v0.1.0
```

The run builds the code at the tag, so a fix in the code ships in the next version. A rerun never touches a release that is already published. When the release is still a draft, the rerun replaces the dmg and the zip and publishes it.

A PR that changes a release file runs `release.yml` with a throwaway certificate from `scripts/create-signing-cert.sh`. It builds, checks and tests the app, and keeps the dmg and the zip as the `macos-arm64` workflow artifact. It never reads the signing secrets and publishes nothing. A manual run at a branch does the same.
## Install a release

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

Mount the dmg and drag `Dogear.app` to `/Applications`, or copy it:

```sh
ditto dist/mac-arm64/Dogear.app /Applications/Dogear.app
```

The installed app keeps its library in `~/Library/Application Support/dogear`. `pnpm dev` used that folder until development runs moved to `.dogear-dev/`, so the books you imported before then are already there.

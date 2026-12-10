# Build Dogear for macOS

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

## Install a local build

Mount the dmg and drag `Dogear.app` to `/Applications`, or copy it:

```sh
ditto dist/mac-arm64/Dogear.app /Applications/Dogear.app
```

The installed app keeps its library in `~/Library/Application Support/dogear`, the same folder that `pnpm dev` uses, so the books you read in development are already there.

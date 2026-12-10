// electron-builder afterPack hook. Signs Dogear.app with the self-signed certificate.
// electron-builder only signs with identities that macOS trusts, so the config sets `identity: null` and this hook signs instead.
// The certificate comes from $DOGEAR_SIGNING_DIR, or ~/.config/dogear-signing, as written by scripts/create-signing-cert.sh.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

// A failed command is reported without its arguments, because they hold the certificate password.
function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })

  if (result.status !== 0) {
    const reason = result.stderr || result.error?.message || `exit ${result.status}`

    throw new Error(`${command} ${args[0]} failed: ${reason.trim()}`)
  }

  return result.stdout
}

export default async function signMac({ appOutDir, packager, electronPlatformName }) {
  if (electronPlatformName !== 'darwin') return

  const dir = process.env.DOGEAR_SIGNING_DIR || join(homedir(), '.config/dogear-signing')
  const p12 = join(dir, 'certificate.p12')

  if (!existsSync(p12)) {
    throw new Error(`No signing certificate at ${p12}. Run scripts/create-signing-cert.sh first.`)
  }

  const password = readFileSync(join(dir, 'password'), 'utf8').trim()
  const app = join(appOutDir, `${packager.appInfo.productFilename}.app`)
  const temp = mkdtempSync(join(tmpdir(), 'dogear-sign-'))
  const keychain = join(temp, 'signing.keychain-db')
  const keychainPassword = randomBytes(24).toString('hex')

  try {
    run('security', ['create-keychain', '-p', keychainPassword, keychain])
    run('security', ['unlock-keychain', '-p', keychainPassword, keychain])
    run('security', ['import', p12, '-k', keychain, '-P', password, '-T', '/usr/bin/codesign'])

    // Lets codesign use the key without a keychain prompt.
    run('security', [
      'set-key-partition-list',
      '-S',
      'apple-tool:,apple:',
      '-s',
      '-k',
      keychainPassword,
      keychain,
    ])

    // On macOS 26, codesign finds an identity only in a keychain on the search list, even with --keychain.
    // delete-keychain below takes it off the list again.
    const searchList = [...run('security', ['list-keychains', '-d', 'user']).matchAll(/"(.+)"/g)]

    run('security', [
      'list-keychains',
      '-d',
      'user',
      '-s',
      keychain,
      ...searchList.map(([, path]) => path),
    ])

    const identity = /\b([0-9A-F]{40})\b/.exec(
      run('security', ['find-identity', '-p', 'codesigning', keychain]),
    )?.[1]

    if (!identity) throw new Error(`${p12} holds no code signing identity`)

    run('codesign', [
      '--force',
      '--sign',
      identity,
      '--keychain',
      keychain,
      '--timestamp=none',
      '--deep',
      app,
    ])

    run('codesign', ['--verify', '--deep', '--strict', app])
  } finally {
    try {
      run('security', ['delete-keychain', keychain])
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  }
}

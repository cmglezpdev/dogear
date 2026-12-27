// Windows cannot check a self-signed certificate, so Dogear checks its updates itself. The build
// puts the certificate, without its private key, in the app, and the private key signs the feed.
import { execFileSync } from 'node:child_process'
import { createPrivateKey, X509Certificate } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const directory = process.env.DOGEAR_SIGNING_DIR || join(homedir(), '.config/dogear-signing')
const p12 = join(directory, 'certificate.p12')

export function readIdentity() {
  if (!existsSync(p12)) throw new Error(`No signing certificate at ${p12}`)

  // `-legacy` reads the old ciphers of a .p12 that macOS wrote.
  const pem = execFileSync(
    'openssl',
    ['pkcs12', '-legacy', '-nodes', '-in', p12, '-passin', `file:${join(directory, 'password')}`],
    { encoding: 'utf8' },
  )

  return { certificate: new X509Certificate(pem), privateKey: createPrivateKey(pem) }
}

export const trustedCertificate = (appOutDir) => join(appOutDir, 'resources/certificate.pem')

// A build without the certificate works, but refuses every update.
export function trustCertificate({ appOutDir }) {
  if (existsSync(p12))
    writeFileSync(trustedCertificate(appOutDir), readIdentity().certificate.toString())
  else console.warn(`No signing certificate at ${p12}, so this build cannot update itself.`)
}

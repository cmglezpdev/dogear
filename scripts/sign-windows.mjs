// Windows cannot check a self-signed certificate, so Dogear checks its updates itself. The build
// puts the certificate, without its private key, in the app, and the private key signs the feed.
import { execFileSync } from 'node:child_process'
import { createPrivateKey, X509Certificate } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const directory = process.env.DOGEAR_SIGNING_DIR || join(homedir(), '.config/dogear-signing')
const p12 = join(directory, 'certificate.p12')

// Node cannot open a .p12, and the OpenSSL that is on the PATH may not know the old ciphers of one
// that macOS wrote. Windows opens both kinds.
const open = `
$ErrorActionPreference = 'Stop'
$folder = $env:DOGEAR_SIGNING_DIR
$password = [IO.File]::ReadAllText("$folder/password").Trim()
$certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new("$folder/certificate.p12", $password, 'Exportable')
$key = $certificate.PrivateKey.ExportParameters($true)
@{
  certificate = [Convert]::ToBase64String($certificate.RawData)
  n = [Convert]::ToBase64String($key.Modulus)
  e = [Convert]::ToBase64String($key.Exponent)
  d = [Convert]::ToBase64String($key.D)
  p = [Convert]::ToBase64String($key.P)
  q = [Convert]::ToBase64String($key.Q)
  dp = [Convert]::ToBase64String($key.DP)
  dq = [Convert]::ToBase64String($key.DQ)
  qi = [Convert]::ToBase64String($key.InverseQ)
} | ConvertTo-Json`

export function readIdentity() {
  if (!existsSync(p12)) throw new Error(`No signing certificate at ${p12}`)

  const { certificate, ...key } = JSON.parse(
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', open], {
      // PowerShell 7 sets a PSModulePath from which Windows PowerShell cannot load its modules.
      env: { ...process.env, PSModulePath: '', DOGEAR_SIGNING_DIR: resolve(directory) },
      encoding: 'utf8',
    }),
  )

  const jwk = { kty: 'RSA' }

  for (const [name, value] of Object.entries(key))
    jwk[name] = Buffer.from(value, 'base64').toString('base64url')

  return {
    certificate: new X509Certificate(Buffer.from(certificate, 'base64')),
    privateKey: createPrivateKey({ key: jwk, format: 'jwk' }),
  }
}

export const trustedCertificate = (appOutDir) => join(appOutDir, 'resources/certificate.pem')

// A build without the certificate works, but refuses every update.
export function trustCertificate({ appOutDir }) {
  if (existsSync(p12))
    writeFileSync(trustedCertificate(appOutDir), readIdentity().certificate.toString())
  else console.warn(`No signing certificate at ${p12}, so this build cannot update itself.`)
}

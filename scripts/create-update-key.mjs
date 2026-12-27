// Creates the Ed25519 key that signs Windows updates.
// Usage: node scripts/create-update-key.mjs [directory]
// The directory defaults to $DOGEAR_SIGNING_DIR, then ~/.config/dogear-signing.
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const directory =
  process.argv[2] ?? process.env.DOGEAR_SIGNING_DIR ?? join(homedir(), '.config/dogear-signing')

const path = join(directory, 'update-key.pem')

const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
  privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
  publicKeyEncoding: { format: 'der', type: 'spki' },
})

mkdirSync(directory, { recursive: true, mode: 0o700 })

// `wx` never replaces a key: installed copies would refuse every update signed with the new one.
writeFileSync(path, privateKey, { flag: 'wx', mode: 0o600 })

console.log(`Wrote ${path}. Back it up in a password manager. See docs/release.md.`)
console.log(`updatePublicKey: ${publicKey.toString('base64')}`)

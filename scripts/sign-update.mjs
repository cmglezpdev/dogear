// Signs the Windows update feed with the key in $DOGEAR_UPDATE_KEY, and checks it as the app does.
// Usage: node scripts/sign-update.mjs <latest.yml> [public key]
// The public key defaults to `updatePublicKey` in package.json, which the released app trusts.
import { readFileSync, writeFileSync } from 'node:fs'
import { parse } from 'yaml'
import { isFeedSigned, signFeed } from '../src/main/updateSignature.ts'

const { updatePublicKey } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
)

const [path, publicKey = updatePublicKey] = process.argv.slice(2)
const privateKey = process.env.DOGEAR_UPDATE_KEY

if (!path) throw new Error('Usage: node scripts/sign-update.mjs <latest.yml> [public key]')
if (!privateKey) throw new Error('Set DOGEAR_UPDATE_KEY to the contents of update-key.pem.')

const feed = readFileSync(path, 'utf8').replace(/^signature: .*\n/m, '')
const signed = `${feed.trimEnd()}\nsignature: ${signFeed(parse(feed), privateKey)}\n`

if (!isFeedSigned(parse(signed), publicKey))
  throw new Error('DOGEAR_UPDATE_KEY is not the key that the app trusts, so it would refuse this.')

writeFileSync(path, signed)
console.log(`Signed ${path}`)

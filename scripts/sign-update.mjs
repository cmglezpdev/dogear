// Signs the Windows update feed that electron-builder wrote, and checks it as the built app does.
// Usage: node scripts/sign-update.mjs [output folder]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { isFeedSigned, signFeed } from '../src/main/updateSignature.ts'
import { readIdentity, trustedCertificate } from './sign-windows.mjs'

const output = process.argv[2] ?? 'dist'
const path = join(output, 'latest.yml')
const feed = readFileSync(path, 'utf8').replace(/^signature: .*\n/m, '')
const signature = signFeed(parse(feed), readIdentity().privateKey)
const signed = `${feed.trimEnd()}\nsignature: ${signature}\n`
const trusted = readFileSync(trustedCertificate(join(output, 'win-unpacked')), 'utf8')

if (!isFeedSigned(parse(signed), trusted))
  throw new Error('The app was built with another certificate, so it would refuse this update.')

writeFileSync(path, signed)
console.log(`Signed ${path}`)

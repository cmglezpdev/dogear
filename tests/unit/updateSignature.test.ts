import { generateKeyPairSync } from 'node:crypto'
import { expect, test } from 'vitest'
import { isFeedSigned, signFeed } from '@main/updateSignature'

const newKeys = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
    publicKeyEncoding: { format: 'der', type: 'spki' },
  })

  return { privateKey, publicKey: publicKey.toString('base64') }
}

const { privateKey, publicKey } = newKeys()
const file = { url: 'Dogear-0.2.0-x64-setup.exe', sha512: 'abc=' }
const feed = { version: '0.2.0', files: [file], releaseNotes: 'Notes' }
const signed = { ...feed, signature: signFeed(feed, privateKey) }

test('a feed signed with the key of the app is accepted', () => {
  expect(isFeedSigned(signed, publicKey)).toBe(true)
})

test('a feed signed with another key is refused', () => {
  expect(isFeedSigned(signed, newKeys().publicKey)).toBe(false)
})

test.each([
  ['no signature', feed],
  ['an empty signature', { ...signed, signature: '' }],
  ['another version', { ...signed, version: '0.3.0' }],
  ['another installer', { ...signed, files: [{ ...file, sha512: 'abd=' }] }],
  ['a second file', { ...signed, files: [file, { ...file, sha512: 'abd=' }] }],
  ['no list of files', { ...signed, files: undefined, path: file.url, sha512: file.sha512 }],
  ['a package', { ...signed, packages: { x64: { path: 'other.7z', sha512: 'abd=' } } }],
  ['nothing in it', null],
])('a feed with %s is refused', (_, changed) => {
  expect(isFeedSigned(changed, publicKey)).toBe(false)
})

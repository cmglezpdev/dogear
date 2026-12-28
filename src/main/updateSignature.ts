import { sign, verify, type KeyLike } from 'node:crypto'
import { z } from 'zod'

// What electron-updater downloads and checks: the first file, by its SHA-512. A second file or a
// package would be something that the signature does not cover.
const FeedSchema = z.object({
  version: z.string(),
  files: z.tuple([z.object({ sha512: z.string() })]),
  packages: z.undefined().optional(),
})

const SignedFeedSchema = FeedSchema.extend({ signature: z.string() })

// The version is signed too, so that nobody can offer an old installer as a new one.
const signedBytes = ({ version, files: [{ sha512 }] }: z.infer<typeof FeedSchema>): Buffer =>
  Buffer.from(`Dogear update\n${version}\n${sha512}`)

export const signFeed = (feed: unknown, privateKey: KeyLike): string =>
  sign('sha256', signedBytes(FeedSchema.parse(feed)), privateKey).toString('base64')

// `certificate` is a PEM, of which this uses only the public key.
export function isFeedSigned(feed: unknown, certificate: string): boolean {
  const { data } = SignedFeedSchema.safeParse(feed)

  return (
    data !== undefined &&
    verify('sha256', signedBytes(data), certificate, Buffer.from(data.signature, 'base64'))
  )
}

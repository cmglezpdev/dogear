import { sign, verify } from 'node:crypto'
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
  Buffer.from(`${version}\n${sha512}`)

export const signFeed = (feed: unknown, privateKey: string): string =>
  sign(null, signedBytes(FeedSchema.parse(feed)), privateKey).toString('base64')

// `publicKey` is the base64 of the DER, as in `updatePublicKey` in package.json.
export function isFeedSigned(feed: unknown, publicKey: string): boolean {
  const { data } = SignedFeedSchema.safeParse(feed)

  return (
    data !== undefined &&
    verify(
      null,
      signedBytes(data),
      { key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' },
      Buffer.from(data.signature, 'base64'),
    )
  )
}

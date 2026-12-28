import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { replaceFile } from '@main/files'
import {
  ApiKeySchema,
  BaseUrlSchema,
  KeyedProviderSchema,
  type KeyedProviderId,
  type SavedKeys,
} from '@shared/contracts'

export interface Cipher {
  isAvailable(): Promise<boolean>
  encrypt(text: string): Promise<Buffer>
  decrypt(sealed: Buffer): Promise<string>
}

// The encrypted part. It holds the address too, so an edited file cannot send the key elsewhere.
const CredentialSchema = z.object({
  provider: KeyedProviderSchema,
  baseUrl: BaseUrlSchema,
  key: ApiKeySchema,
})

export type Credential = z.infer<typeof CredentialSchema>

// `lastFour` and `baseUrl` are only for Settings to show.
const EntrySchema = z.object({ sealed: z.base64(), lastFour: z.string(), baseUrl: z.string() })

type Entries = Partial<Record<KeyedProviderId, z.infer<typeof EntrySchema>>>

// One API key per provider in `keys.json`, encrypted. Error messages reach the renderer, so they
// name no path.
export class KeyStore {
  private readonly path: string
  private lastWrite: Promise<unknown> = Promise.resolve()

  constructor(
    folder: string,
    private readonly cipher: Cipher,
  ) {
    this.path = join(folder, 'keys.json')
  }

  async list(): Promise<SavedKeys> {
    return shown(await this.entries())
  }

  // Null when there is no key, or none that can be used: it does not decrypt, or it was saved for
  // another provider.
  async read(provider: KeyedProviderId): Promise<Credential | null> {
    const entry = (await this.entries())[provider]

    if (!entry) return null

    try {
      const text = await this.cipher.decrypt(Buffer.from(entry.sealed, 'base64'))
      const credential = CredentialSchema.parse(JSON.parse(text))

      return credential.provider === provider ? credential : null
    } catch {
      return null
    }
  }

  async save(credential: Credential): Promise<SavedKeys> {
    const { provider, baseUrl, key } = credential
    const sealed = await this.cipher.encrypt(JSON.stringify({ provider, baseUrl, key }))

    return this.change((entries) => {
      entries[provider] = { sealed: sealed.toString('base64'), lastFour: key.slice(-4), baseUrl }
    })
  }

  remove(provider: KeyedProviderId): Promise<SavedKeys> {
    return this.change((entries) => {
      delete entries[provider]
    })
  }

  // Changes run one after another, because each one rewrites the whole file.
  private change(edit: (entries: Entries) => void): Promise<SavedKeys> {
    const write = this.lastWrite.then(async () => {
      const entries = await this.entries()

      edit(entries)
      await this.write(entries)

      return shown(entries)
    })

    this.lastWrite = write.catch(() => undefined)

    return write
  }

  private async write(entries: Entries): Promise<void> {
    const temporary = `${this.path}.tmp`

    try {
      await writeFile(temporary, JSON.stringify(entries), { mode: 0o600, flush: true })
      await replaceFile(temporary, this.path)
    } catch {
      await rm(temporary, { force: true }).catch(() => undefined)

      throw new Error('Dogear cannot write to its data folder, or the disk is full.')
    }
  }

  // Leaves out damaged entries. The next change drops them from the file.
  private async entries(): Promise<Entries> {
    const text = await readFile(this.path, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '{}'

      throw new Error('Dogear cannot read its saved keys.')
    })

    let file: unknown

    try {
      file = JSON.parse(text)
    } catch {
      return {}
    }

    const saved = new Map<string, unknown>(Object.entries(file ?? {}))
    const entries: Entries = {}

    for (const provider of KeyedProviderSchema.options) {
      const entry = EntrySchema.safeParse(saved.get(provider))

      if (entry.success) entries[provider] = entry.data
    }

    return entries
  }
}

function shown(entries: Entries): SavedKeys {
  const keys: SavedKeys = {}

  for (const provider of KeyedProviderSchema.options) {
    const entry = entries[provider]

    if (entry) keys[provider] = { lastFour: entry.lastFour, baseUrl: entry.baseUrl }
  }

  return keys
}

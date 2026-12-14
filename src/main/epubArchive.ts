import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate'

export const containerPath = 'META-INF/container.xml'

export type Archive = Map<string, { data: Uint8Array; stored: boolean }>

// fflate reads a name without the UTF-8 flag as Latin-1, but many tools write UTF-8 without it.
function entryName(name: string): string {
  const bytes = Buffer.from(name, 'latin1')

  if (bytes.toString('latin1') !== name) return name

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return name
  }
}

export function readArchive(bytes: Uint8Array, wanted?: (name: string) => boolean): Archive {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const names = new Map<string, string>()
  const stored = new Set<string>()

  // fflate hides the flag that marks a name as UTF-8. It filters in the order of the central
  // directory, so this reads the same record. A ZIP64 file keeps the offset elsewhere.
  let record = zip.readUInt32LE(zip.lastIndexOf('PK\x05\x06') + 16)

  const files = unzipSync(bytes, {
    filter: (file) => {
      const known = record + 46 <= zip.length
      const utf8 = known && (zip.readUInt16LE(record + 8) & 0x800) !== 0

      if (known)
        record += [28, 30, 32].reduce((size, at) => size + zip.readUInt16LE(record + at), 46)

      names.set(file.name, utf8 ? file.name : entryName(file.name))
      if (!file.compression) stored.add(file.name)

      return wanted?.(file.name) ?? true
    },
  })

  return new Map(
    Object.entries(files).map(([name, data]) => [
      names.get(name) ?? name,
      {
        data,
        stored: stored.has(name) || /\.(jpe?g|png|gif|webp|mp[34]|m4[av]|woff2?)$/i.test(name),
      },
    ]),
  )
}

// Reading systems recognise an EPUB by its first entry, an uncompressed `mimetype`.
export function writeArchive(archive: Archive): Uint8Array {
  const files: Zippable = { mimetype: [strToU8('application/epub+zip'), { level: 0 }] }

  for (const [name, { data, stored }] of archive)
    if (name !== 'mimetype') files[name] = [data, { level: stored ? 0 : 6 }]

  return zipSync(files)
}

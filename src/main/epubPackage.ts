import { XMLParser } from 'fast-xml-parser'
import { z } from 'zod'

// EPUB metadata parsing

export const xml = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true })

export const ContainerSchema = z.object({
  container: z.object({
    rootfiles: z.object({ rootfile: z.object({ '@_full-path': z.string() }) }),
  }),
})

export const PackageSchema = z.object({
  package: z.object({
    metadata: z.object({ title: z.unknown().optional(), creator: z.unknown().optional() }),
  }),
})

export function metadataText(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (Array.isArray(value)) return value.map(metadataText).filter(Boolean).join(', ') || null

  const text = z.object({ '#text': z.union([z.string(), z.number()]) }).safeParse(value)

  return text.success ? String(text.data['#text']).trim() || null : null
}

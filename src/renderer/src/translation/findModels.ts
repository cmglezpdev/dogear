import type { ModelInfo } from '@shared/contracts'

// The models whose name and ID hold every word, in the order of the list. A whole ID comes first,
// because others can start with it: `gpt-6.1` and `gpt-6.1-sol`.
export function findModels(models: ModelInfo[], query: string): ModelInfo[] {
  const words = query.toLowerCase().split(/\s+/)

  const found = models.filter(({ name, id }) => {
    const text = `${name} ${id}`.toLowerCase()

    return words.every((word) => text.includes(word))
  })

  const whole =
    listedModel(models, query.trim()) ??
    models.find(({ id }) => id.toLowerCase() === query.trim().toLowerCase())

  return whole ? [whole, ...found.filter((model) => model !== whole)] : found
}

// A provider can tell IDs apart by their case.
export const listedModel = (models: ModelInfo[], id: string): ModelInfo | undefined =>
  models.find((model) => model.id === id)

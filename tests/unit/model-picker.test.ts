import { expect, test } from 'vitest'
import type { ModelInfo } from '@shared/contracts'
import { findModels, listedModel } from '@/translation/findModels'
import { labOf, logoOf } from '@/translation/logos'

const named = (id: string, name: string): ModelInfo => ({
  id,
  name,
  maker: null,
  inputPrice: null,
  outputPrice: null,
  effort: null,
  releasedAt: null,
})

// Search

test('a search matches every word in the name or the ID and keeps the order', () => {
  const models = [
    named('openai/gpt-6.1-sol', 'GPT-6.1 Sol'),
    named('anthropic/claude-haiku-5.5', 'Claude Haiku 5.5'),
    named('openai/gpt-6.1', 'GPT-6.1'),
    named('anthropic/claude-haiku-4.5', 'Claude Haiku 4.5'),
  ]

  const ids = (query: string) => findModels(models, query).map(({ id }) => id)

  expect(ids('HAIKU')).toEqual(['anthropic/claude-haiku-5.5', 'anthropic/claude-haiku-4.5'])
  expect(ids(' haiku  anthropic/ 4.5 ')).toEqual(['anthropic/claude-haiku-4.5'])
  expect(ids('gpt')).toEqual(['openai/gpt-6.1-sol', 'openai/gpt-6.1'])
  expect(ids('gemini')).toEqual([])
  expect(ids('')).toHaveLength(4)

  // A whole ID comes first, so Return takes that model
  expect(ids('openai/gpt-6.1')).toEqual(['openai/gpt-6.1', 'openai/gpt-6.1-sol'])
  expect(ids('OpenAI/GPT-6.1')).toEqual(['openai/gpt-6.1', 'openai/gpt-6.1-sol'])
})

test('IDs that differ only in case are two models', () => {
  const models = [named('team/model', 'Small'), named('Team/Model', 'Large')]

  expect(findModels(models, 'Team/Model').map(({ name }) => name)).toEqual(['Large', 'Small'])
  expect(listedModel(models, 'Team/Model')?.name).toBe('Large')
  expect(listedModel(models, 'TEAM/MODEL')).toBeUndefined()
})

// Makers

test('the maker comes from the provider, the ID or the family of the model', () => {
  const makers: [string, string | null, string][] = [
    ['anthropic/claude-haiku-5.5', 'anthropic', 'Anthropic'],
    ['anthropic/claude-haiku-5.5', null, 'Anthropic'],
    ['~anthropic/claude-haiku-latest', null, 'Anthropic'],
    ['x-ai/grok-4.7', null, 'xAI'],
    ['spacexai/grok-4.7', 'spacexai', 'xAI'],
    ['z-ai/glm-5', null, 'Z.ai'],
    ['bytedance-seed/seed-2', null, 'ByteDance'],
    ['meta-llama/llama-4', null, 'Meta'],
    ['Qwen/Qwen3-32B', null, 'Alibaba'],
    ['gpt-6-luna', null, 'OpenAI'],
    ['o3', null, 'OpenAI'],
    ['claude-haiku-5-5', null, 'Anthropic'],
    ['gemma3:4b', null, 'Google'],
    ['accounts/fireworks/models/llama-v3p1-8b-instruct', null, 'Meta'],
  ]

  for (const [id, maker, name] of makers) {
    const lab = labOf(id, maker)

    expect(lab.name, id).toBe(name)
    expect(logoOf(lab.id), id).toBeDefined()
  }
})

test('a company without a logo keeps its own name, and an unknown maker has none', () => {
  expect(labOf('morph/morph-v3-fast', 'morph')).toEqual({ id: 'morph', name: 'morph' })
  expect(logoOf('morph')).toBeUndefined()

  // Made from a DeepSeek model, by another company
  expect(labOf('tngtech/deepseek-r1t2-chimera').id).toBe('tngtech')
  expect(logoOf('constructor')).toBeUndefined()

  expect(labOf('my-model').name).toBeNull()
  expect(logoOf(labOf('my-model').id)).toBeDefined()
})

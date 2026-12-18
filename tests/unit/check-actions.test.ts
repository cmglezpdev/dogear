import { afterEach, beforeEach, expect, test } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const script = resolve('scripts/check-actions.mjs')
const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1'

let directory: string

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'dogear-check-actions-'))
  mkdirSync(join(directory, '.github/workflows'), { recursive: true })
})

afterEach(() => rmSync(directory, { recursive: true, force: true }))

function check(workflow: string): { status: number | null; stderr: string } {
  writeFileSync(join(directory, '.github/workflows/w.yml'), workflow)

  const { status, stderr } = spawnSync(process.execPath, [script], {
    cwd: directory,
    encoding: 'utf8',
  })

  return { status, stderr }
}

test('accepts a full SHA and a local action', () => {
  const workflow = [
    'jobs:',
    '  a:',
    '    steps:',
    `      - uses: actions/checkout@${sha} # v7.0.1`,
    '      - uses: ./.github/actions/x',
  ].join('\n')

  expect(check(workflow).status).toBe(0)
})

test('rejects a tag, a branch and a short SHA', () => {
  const { status, stderr } = check(
    [
      'jobs:',
      '  a:',
      '    steps:',
      '      - uses: actions/checkout@v7.0.1',
      '      - name: Cache',
      '        uses: actions/cache@main',
      `      - uses: 'actions/setup-node@${sha.slice(0, 7)}'`,
    ].join('\n'),
  )

  expect(status).toBe(1)
  expect(stderr).toContain('w.yml jobs.a.steps[0]: actions/checkout@v7.0.1')
  expect(stderr).toContain('w.yml jobs.a.steps[1]: actions/cache@main')
  expect(stderr).toContain('w.yml jobs.a.steps[2]: actions/setup-node@3d3c42e')
})

test('reads a flow mapping, a quoted key and a reusable workflow', () => {
  const { status, stderr } = check(
    [
      'jobs:',
      '  a:',
      '    steps:',
      '      - { uses: actions/checkout@main }',
      '      - "uses": actions/cache@main',
      '  b:',
      '    uses: octo/repo/.github/workflows/x.yml@v1',
    ].join('\n'),
  )

  expect(status).toBe(1)
  expect(stderr).toContain('w.yml jobs.a.steps[0]: actions/checkout@main')
  expect(stderr).toContain('w.yml jobs.a.steps[1]: actions/cache@main')
  expect(stderr).toContain('w.yml jobs.b: octo/repo/.github/workflows/x.yml@v1')
})

test('ignores uses: inside a run script', () => {
  const workflow =
    'jobs:\n  a:\n    steps:\n      - run: |\n          echo "uses: actions/checkout@main"\n'

  expect(check(workflow).status).toBe(0)
})

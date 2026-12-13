import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { parseReleaseNotes } from '@main/updateState'

const changelog = `# Changelog

## [0.2.0](https://github.com/cmglezpdev/dogear/compare/v0.1.0...v0.2.0) (2026-12-20)


### Features

* **updates:** install [signed](https://example.com) releases ([#48](https://github.com/x/48)) ([abc1234](https://github.com/x/abc1234))


### Bug Fixes

* keep the page ([def5678](https://github.com/x/def5678))

## 0.1.0 (2026-12-11)


### Features

* first release ([0123abc](https://github.com/x/0123abc))
`

let directory: string
let path: string

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'dogear-release-notes-'))
  path = join(directory, 'CHANGELOG.md')
  writeFileSync(path, changelog)
})

afterEach(() => rmSync(directory, { recursive: true, force: true }))

const notes = (version: string): string =>
  execFileSync(process.execPath, ['scripts/release-notes.mjs', version, path], {
    encoding: 'utf8',
    stdio: 'pipe',
  })

test('a version under a linked heading becomes plain notes that the app can read', () => {
  expect(notes('0.2.0')).toBe(
    '### Features\n\n* install signed releases\n\n### Bug Fixes\n\n* keep the page\n',
  )

  expect(parseReleaseNotes(notes('0.2.0'))).toEqual([
    { title: 'Features', items: ['install signed releases'] },
    { title: 'Bug Fixes', items: ['keep the page'] },
  ])
})

test('the first version, under a heading with no link, works too', () => {
  expect(notes('0.1.0')).toBe('### Features\n\n* first release\n')
})

test('a version that the changelog does not have stops the build', () => {
  expect(() => notes('0.3.0')).toThrow('has no section for 0.3.0')
})

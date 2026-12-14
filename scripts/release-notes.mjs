// Prints one version's notes from CHANGELOG.md as plain text, for latest-mac.yml.
// Usage: node scripts/release-notes.mjs <version> [CHANGELOG.md]
import { readFileSync } from 'node:fs'

const [version, path = 'CHANGELOG.md'] = process.argv.slice(2)

if (!version) throw new Error('Usage: node scripts/release-notes.mjs <version> [CHANGELOG.md]')

const lines = readFileSync(path, 'utf8').split('\n')
const heading = (line) => line.startsWith('## ')

const start = lines.findIndex(
  (line) =>
    heading(line) && (line.startsWith(`## [${version}]`) || line.startsWith(`## ${version} `)),
)

if (start === -1) throw new Error(`${path} has no section for ${version}`)

const end = lines.findIndex((line, index) => index > start && heading(line))

const notes = lines
  .slice(start + 1, end === -1 ? undefined : end)
  .map((line) =>
    line
      .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, '')
      .replace(/^\* \*\*[^*]+:\*\* /, '* ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .trimEnd(),
  )
  .join('\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

process.stdout.write(`${notes}\n`)

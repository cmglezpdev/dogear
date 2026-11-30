// Colours in renderer CSS live only in token blocks: :root and the app colour registry, which is any
// rule whose selectors are only :root or [data-color...]. Every other rule uses var(--token).
import { globSync, readFileSync } from 'node:fs'

const colour = /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g

const selector = String.raw`(?::root|\[data-color[^\]]*\])`
// A rule starts at the start of the file or after a brace, a semicolon or a comment, so a selector
// that only ends in :root or [data-color...] (`.card [data-color='rose']`, `.a, :root`) is no token block.
const ruleStart = String.raw`(?<=(?:^|[{};]|\*/)\s*)`

const tokenBlock = new RegExp(
  String.raw`${ruleStart}${selector}(?:\s*,\s*${selector})*\s*\{[^}]*\}`,
  'g',
)

const files = globSync('src/renderer/src/**/*.css').filter(
  (file) => !file.includes('/components/ui/'),
)

let errors = 0

for (const file of files) {
  // Blank the token blocks but keep their newlines, so reported line numbers stay right.
  const text = readFileSync(file, 'utf8').replace(tokenBlock, (block) =>
    block.replace(/[^\n]/g, ' '),
  )

  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(colour)) {
      errors += 1

      console.error(
        `${file}:${index + 1}:${match.index + 1}  colour ${match[0]} outside a token block. Add a token to :root and use var(--token).`,
      )
    }
  })
}

if (errors) {
  console.error(`\n${errors} colour literal${errors === 1 ? '' : 's'} outside a token block.`)
  process.exit(1)
}

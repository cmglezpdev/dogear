// Colours in renderer CSS live only in :root token blocks; every other rule uses var(--token).
import { globSync, readFileSync } from 'node:fs'

const colour = /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(/g

const files = globSync('src/renderer/src/**/*.css').filter(
  (file) => !file.includes('/components/ui/'),
)

let errors = 0

for (const file of files) {
  // Blank the :root blocks but keep their newlines, so reported line numbers stay right.
  const text = readFileSync(file, 'utf8').replace(/:root\s*\{[^}]*\}/g, (block) =>
    block.replace(/[^\n]/g, ' '),
  )

  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(colour)) {
      errors += 1

      console.error(
        `${file}:${index + 1}:${match.index + 1}  colour ${match[0]} outside :root. Add a token to :root and use var(--token).`,
      )
    }
  })
}

if (errors) {
  console.error(`\n${errors} colour literal${errors === 1 ? '' : 's'} outside :root.`)
  process.exit(1)
}

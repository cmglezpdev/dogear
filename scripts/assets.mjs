import { cp, mkdir } from 'node:fs/promises'

const target = new URL('../src/renderer/public/pdfjs/', import.meta.url)

await mkdir(target, { recursive: true })
for (const directory of ['cmaps', 'standard_fonts', 'wasm'])
  await cp(
    new URL(`../node_modules/pdfjs-dist/${directory}`, import.meta.url),
    new URL(directory, target),
    { recursive: true },
  )

// Draws the images in public/: the icons from design/icons/icon.html, and og.png from the built
// page. Run `pnpm --dir site images` after either of them changes.
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import sharp from 'sharp'

const folder = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const dist = folder('../dist/')
const out = folder('../public/')

await drawIcons()
await drawCard()

// Icons

async function drawIcons() {
  const page = await readFile(folder('../../design/icons/icon.html'), 'utf8')
  // A comment in the page names the element too.
  const markup = page.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ')
  const art = /<svg id="icon"[^>]*>(.*?)<\/svg>/.exec(markup)?.[1]?.trim()

  if (!art) throw new Error('design/icons/icon.html has no <svg id="icon">.')

  // The master keeps the margin of a Mac icon. A favicon has no room for it.
  const draw = (content: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="100 100 824 824">${content}</svg>`

  const icon = draw(art)

  const png = (svg: string, size: number) =>
    sharp(Buffer.from(svg), { density: 600 }).resize(size, size).png().toBuffer()

  await writeFile(join(out, 'favicon.svg'), `${icon}\n`)
  await writeFile(join(out, 'icon-192.png'), await png(icon, 192))
  await writeFile(join(out, 'icon-512.png'), await png(icon, 512))

  // iOS rounds the corners itself and paints transparent ones black.
  await writeFile(
    join(out, 'apple-touch-icon.png'),
    await png(draw(art.replace('rx="185"', '')), 180),
  )

  const sizes = [16, 32, 48]

  await writeFile(
    join(out, 'favicon.ico'),
    ico(await Promise.all(sizes.map(async (size) => ({ size, data: await png(icon, size) })))),
  )
}

// An .ico file is a 6-byte header, a 16-byte entry per image, then the PNG files.
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * images.length)

  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)

  let offset = header.length

  for (const [index, { size, data }] of images.entries()) {
    const entry = 6 + 16 * index

    header.writeUInt8(size, entry)
    header.writeUInt8(size, entry + 1)
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(data.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += data.length
  }

  return Buffer.concat([header, ...images.map(({ data }) => data)])
}

// Link preview

async function drawCard() {
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.woff2': 'font/woff2',
  }

  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost')
    const file = join(dist, pathname.endsWith('/') ? `${pathname}index.html` : pathname)
    const body = await readFile(file).catch(() => null)

    if (!body) return response.writeHead(404).end()

    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
    response.end(body)
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  const { port } = server.address() as AddressInfo
  const browser = await chromium.launch()

  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
    const reader = await readFile(folder('../src/assets/reader.jpg'), 'base64')

    await page.goto(`http://127.0.0.1:${port}/`)

    await page.evaluate(async (card) => {
      const title = document.querySelector('h1')?.innerHTML ?? ''
      const logo = document.querySelector('header svg')?.outerHTML ?? ''

      document.documentElement.classList.remove('js')
      document.body.innerHTML = card.replace('{title}', title).replace('{logo}', logo)
      await document.fonts.ready
      await Promise.all([...document.images].map((image) => image.decode()))
    }, cardHTML(reader))

    await sharp(await page.screenshot())
      .png({ palette: true, quality: 95, effort: 10 })
      .toFile(join(out, 'og.png'))
  } finally {
    await browser.close()
    server.close()
  }
}

function cardHTML(reader: string): string {
  return `
    <style>
      body { position: relative; width: 1200px; height: 630px; overflow: hidden }
      .fold { position: absolute; top: 0; right: 0; width: 132px; height: 132px; z-index: 2 }
      .brand { position: absolute; left: 64px; top: 50px; display: flex; align-items: center; gap: 14px; font: 600 34px var(--font-sans, 'Inter Variable'); letter-spacing: -0.02em }
      .brand svg { width: 44px; height: 44px }
      .title { position: absolute; left: 60px; top: 140px; width: 600px; font-size: 118px; line-height: 0.98; letter-spacing: -0.035em }
      .what { position: absolute; left: 64px; bottom: 50px; font-size: 38px; line-height: 1.2 }
      .sheet { position: absolute; left: 492px; top: 392px; width: 780px; height: 320px; overflow: hidden; border-radius: 10px; background: #fff; box-shadow: 0 0 0 1px var(--line), 0 24px 60px -20px #0008; transform: rotate(-2.5deg) }
      .sheet img { position: absolute; left: -164px; top: -572px; width: 1400px; max-width: none; clip-path: inset(592px 470px 0 140px) }
    </style>
    <div class="sheet"><img src="data:image/jpeg;base64,${reader}" alt="" /></div>
    <div class="fold"></div>
    <div class="brand">{logo}dogear</div>
    <div class="title">{title}</div>
    <div class="what">The PDF and EPUB<br />reader for Mac<br />and Windows</div>`
}

// Rasterises design/icons/icon.html into resources/icons/. Run with `pnpm icons`.
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow } from 'electron'

const source = fileURLToPath(new URL('../design/icons/icon.html', import.meta.url))
const target = fileURLToPath(new URL('../resources/icons/', import.meta.url))

// Every pixel size macOS asks for: 16, 32, 128, 256 and 512 points at 1x and 2x.
const sizes = [16, 32, 64, 128, 256, 512, 1024]

// The .iconset names iconutil expects, and the pixel size behind each one.
const iconset = [16, 32, 128, 256, 512].flatMap((points) => [
  [`icon_${points}x${points}.png`, points],
  [`icon_${points}x${points}@2x.png`, points * 2],
])

app.dock?.hide()

// Electron holds back `ready` until this module has finished loading, so the work cannot be awaited
// at the top level.
void app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })

  await win.loadFile(source)

  // The page draws its own SVG on a canvas, so each PNG has exact pixels and a transparent margin.
  const images = await win.webContents.executeJavaScript(`(async () => {
    const svg = new XMLSerializer().serializeToString(document.getElementById('icon'))
    const image = new Image()

    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await image.decode()

    return ${JSON.stringify(sizes)}.map((size) => {
      const canvas = document.createElement('canvas')

      canvas.width = canvas.height = size
      canvas.getContext('2d').drawImage(image, 0, 0, size, size)

      return canvas.toDataURL('image/png').split(',')[1]
    })
  })()`)

  await mkdir(target, { recursive: true })
  for (const [index, size] of sizes.entries())
    await writeFile(join(target, `icon-${size}.png`), Buffer.from(images[index], 'base64'))

  // iconutil only exists on macOS. The PNGs are enough everywhere else.
  if (process.platform === 'darwin') {
    const folder = join(await mkdtemp(join(tmpdir(), 'dogear-icon-')), 'icon.iconset')

    await mkdir(folder)
    for (const [name, size] of iconset)
      await cp(join(target, `icon-${size}.png`), join(folder, name))

    execFileSync('iconutil', ['--convert', 'icns', '--output', join(target, 'icon.icns'), folder])
    await rm(join(folder, '..'), { recursive: true })
  }

  app.quit()
})

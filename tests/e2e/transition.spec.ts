import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors } from './helpers'

declare global {
  interface Window {
    transitionSeen: string[]
    transitionFrozen: Animation[]
    transitionWatching: boolean
  }
}

// Records every view-transition pseudo-element that animates from now on. With `freeze`, each
// animation also stops at 60 ms so a screenshot can show the middle of the morph.
async function watchTransitions(page: Page, freeze = false): Promise<void> {
  await page.evaluate((freezeAnimations) => {
    window.transitionSeen = []
    window.transitionFrozen = []
    window.transitionWatching = true

    const poll = (): void => {
      if (!window.transitionWatching) return

      for (const animation of document.getAnimations()) {
        const pseudo = (animation.effect as KeyframeEffect | null)?.pseudoElement

        if (!pseudo?.startsWith('::view-transition')) continue

        if (!window.transitionSeen.includes(pseudo)) window.transitionSeen.push(pseudo)

        if (freezeAnimations && !window.transitionFrozen.includes(animation)) {
          window.transitionFrozen.push(animation)
          animation.pause()
          animation.currentTime = 60
        }
      }

      requestAnimationFrame(poll)
    }

    poll()
  }, freeze)
}

const seen = (page: Page): Promise<string[]> => page.evaluate(() => window.transitionSeen)

async function release(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.transitionWatching = false
    window.transitionFrozen.forEach((animation) => animation.finish())
  })

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((animation) =>
              (animation.effect as KeyframeEffect | null)?.pseudoElement?.startsWith(
                '::view-transition',
              ),
            ).length,
      ),
    )
    .toBe(0)
}

async function importFixture(
  app: Awaited<ReturnType<typeof launch>>,
  data: string,
  fixture: string,
): Promise<void> {
  const source = join(data, fixture)

  await copyFile(resolve('tests/fixtures', fixture), source)
  await importThroughDialog(app, source)
  await rm(source)
}

test('opening a book morphs its card into the reader and back', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-transition-'))
  const app = await launch(data)

  try {
    const window = await app.firstWindow()
    const errors = collectErrors(window)

    await window.emulateMedia({ reducedMotion: 'no-preference' })
    await importFixture(app, data, 'walk.pdf')

    const card = window.getByRole('button', { name: /Un paseo entre páginas/ })

    await expect(card).toBeVisible()

    // Library to reader
    await watchTransitions(window, true)
    await card.click()
    await expect.poll(() => seen(window)).toContain('::view-transition-group(book-surface)')

    expect(await seen(window)).toEqual(
      expect.arrayContaining([
        '::view-transition-old(book-surface)',
        '::view-transition-new(book-surface)',
      ]),
    )

    await window.screenshot({ path: 'tests/e2e/screenshots/transition-open.png' })
    await release(window)

    await expect(
      window.locator('.textLayer').getByText('Pagina 1: El jardin de las palabras'),
    ).toBeVisible()

    // Reader to library
    await watchTransitions(window, true)
    await window.getByRole('button', { name: 'Library' }).click()
    await expect.poll(() => seen(window)).toContain('::view-transition-group(book-surface)')
    await window.screenshot({ path: 'tests/e2e/screenshots/transition-close.png' })
    await release(window)

    await expect(window.getByRole('heading', { name: 'Your library' })).toBeVisible()
    await expect(card).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('reduced motion switches between the library and the reader instantly', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-transition-reduced-'))
  const app = await launch(data)

  try {
    const window = await app.firstWindow()
    const errors = collectErrors(window)

    await window.emulateMedia({ reducedMotion: 'reduce' })
    await importFixture(app, data, 'walk.pdf')

    const card = window.getByRole('button', { name: /Un paseo entre páginas/ })

    await expect(card).toBeVisible()
    await watchTransitions(window)
    await card.click()

    await expect(
      window.locator('.textLayer').getByText('Pagina 1: El jardin de las palabras'),
    ).toBeVisible()

    await window.getByRole('button', { name: 'Library' }).click()
    await expect(window.getByRole('heading', { name: 'Your library' })).toBeVisible()
    await expect(card).toBeVisible()
    expect(await seen(window)).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

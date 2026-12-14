import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { bookCard, launch, importThroughDialog, collectErrors } from './helpers'

declare global {
  interface Window {
    transitionSeen: string[]
    transitionFrozen: Animation[]
    transitionWatching: boolean
  }
}

const DURATION = 500
const MID_SWING = 0.3

// Records every view-transition pseudo-element that animates from now on. With `freeze`, each
// animation also stops at its start so `seek` can show any moment of the morph.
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
          animation.currentTime = 0
        }
      }

      requestAnimationFrame(poll)
    }

    poll()
  }, freeze)
}

const seen = (page: Page): Promise<string[]> => page.evaluate(() => window.transitionSeen)

// The types the running transition carries, which style.css reads to pick the hinge.
const types = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    ['open', 'close', 'hinge-left', 'hinge-right'].filter((type) =>
      document.documentElement.matches(`:active-view-transition-type(${type})`),
    ),
  )

// Moves every frozen animation to `fraction` of the transition and lets the frame paint.
async function seek(page: Page, fraction: number): Promise<void> {
  await page.evaluate(
    ([time]) => window.transitionFrozen.forEach((animation) => (animation.currentTime = time)),
    [fraction * DURATION],
  )

  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
}

// Saves the committed mid-swing frame. DOGEAR_TRANSITION_FRAMES=<folder> also saves a series of
// frames there, to look at while tuning the animation.
async function capture(page: Page, name: string, committed?: string): Promise<void> {
  const folder = process.env.DOGEAR_TRANSITION_FRAMES

  if (folder)
    for (const fraction of [0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 0.95]) {
      await seek(page, fraction)
      await page.screenshot({ path: join(folder, `${name}-${Math.round(fraction * 100)}.png`) })
    }

  if (committed) {
    await seek(page, MID_SWING)
    await page.screenshot({ path: committed })
  }
}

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

  // The import still reads the source after the click.
  await expect((await app.firstWindow()).getByText('1 book', { exact: true })).toBeVisible()
  await rm(source)
}

const PAGE_ONE = 'Pagina 1: El jardin de las palabras'

test('the cover swings open into the reader and shuts over it on its way back', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-transition-'))
  const app = await launch(data)

  try {
    const window = await app.firstWindow()
    const errors = collectErrors(window)

    await window.emulateMedia({ reducedMotion: 'no-preference' })
    await importFixture(app, data, 'walk.pdf')

    const card = bookCard(window, 'Un paseo entre páginas')

    await expect(card).toBeVisible()

    // Library to reader. A new book opens on page 1, a right-hand page.
    await watchTransitions(window, true)
    await card.click()
    await expect.poll(() => seen(window)).toContain('::view-transition-group(book-surface)')

    // The cover (the old image) animates; the reader under it (the new image) does not.
    expect(await seen(window)).toContain('::view-transition-old(book-surface)')
    expect(await seen(window)).not.toContain('::view-transition-new(book-surface)')
    expect(await types(window)).toEqual(['open', 'hinge-left'])
    await capture(window, 'open', 'tests/e2e/screenshots/transition-open.png')
    await release(window)
    await expect(window.locator('.textLayer').getByText(PAGE_ONE)).toBeVisible()

    // Reader to library
    await watchTransitions(window, true)
    await window.getByRole('button', { name: 'Library' }).click()
    await expect.poll(() => seen(window)).toContain('::view-transition-group(book-surface)')
    expect(await seen(window)).toContain('::view-transition-new(book-surface)')
    expect(await seen(window)).not.toContain('::view-transition-old(book-surface)')
    expect(await types(window)).toEqual(['close', 'hinge-left'])
    await capture(window, 'close', 'tests/e2e/screenshots/transition-close.png')
    await release(window)

    await expect(window.getByRole('heading', { name: 'Your library' })).toBeVisible()
    await expect(card).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

test('a book left on an even page hinges on the right', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-transition-hinge-'))
  const app = await launch(data)

  try {
    const window = await app.firstWindow()
    const errors = collectErrors(window)

    await window.emulateMedia({ reducedMotion: 'no-preference' })
    await importFixture(app, data, 'walk.pdf')

    const card = bookCard(window, 'Un paseo entre páginas')

    // Opens on page 1; the type is read while the transition is held.
    await watchTransitions(window, true)
    await card.click()
    await expect.poll(() => seen(window)).toContain('::view-transition-group(book-surface)')
    expect(await types(window)).toEqual(['open', 'hinge-left'])
    await release(window)

    await expect(window.locator('.textLayer').getByText(PAGE_ONE)).toBeVisible()
    await window.getByRole('button', { name: 'Next page' }).click()
    await expect(window.getByRole('spinbutton', { name: 'Go to page' })).toHaveValue('2')

    // Leaving from page 2 mirrors the hinge, and so does opening the book again on page 2.
    await watchTransitions(window, true)
    await window.getByRole('button', { name: 'Library' }).click()
    await expect.poll(() => seen(window)).toContain('::view-transition-group(book-surface)')
    expect(await types(window)).toEqual(['close', 'hinge-right'])
    await release(window)

    await expect(card).toBeVisible()
    await watchTransitions(window, true)
    await card.click()
    await expect.poll(() => seen(window)).toContain('::view-transition-group(book-surface)')
    expect(await types(window)).toEqual(['open', 'hinge-right'])
    await capture(window, 'open-even')
    await release(window)

    await expect(window.getByRole('spinbutton', { name: 'Go to page' })).toHaveValue('2')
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

    const card = bookCard(window, 'Un paseo entre páginas')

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

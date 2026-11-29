import { test, expect } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors, expectEpubHeading, queryDb } from './helpers'

const NOW = '2026-03-10T09:00:00'

const visits = (data: string): { day: string; page: number }[] =>
  queryDb(data, 'SELECT day, page FROM page_visits ORDER BY page')

test('PDF pages count after resting about 3 seconds, and jumping over pages counts none of them', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-visits-'))
  const app = await launch(data, NOW)

  try {
    const window = await app.firstWindow()
    const errors = collectErrors(window)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await window.getByRole('button', { name: /Un paseo entre páginas/ }).click()

    await expect(window.locator('[data-current-page="1"]')).toBeVisible()
    expect(visits(data)).toEqual([])
    await expect.poll(() => visits(data)).toEqual([{ day: '2026-03-10', page: 1 }])

    await window.locator('.pdf-scroll').focus()

    for (const page of [2, 3]) {
      await window.keyboard.press('ArrowRight')
      await expect(window.locator(`[data-current-page="${page}"]`)).toBeVisible()
      await expect.poll(() => visits(data).map((visit) => visit.page)).toContain(page)
    }

    expect(visits(data).map((visit) => visit.page)).toEqual([1, 2, 3])

    // Jump over pages 4 to 7 to page 8, then back to page 5, and leave before either rests 3 seconds.
    const jump = window.getByRole('spinbutton', { name: 'Ir a la página' })

    await jump.fill('8')
    await jump.press('Enter')
    await expect(window.locator('[data-current-page="8"]')).toBeVisible()
    await jump.fill('5')
    await jump.press('Enter')
    await expect(window.locator('[data-current-page="5"]')).toBeVisible()

    await window.getByRole('button', { name: 'Biblioteca' }).click()
    await expect(window.getByRole('heading', { name: 'Tu biblioteca' })).toBeVisible()

    expect(errors).toEqual([])
    await app.close()
    expect(visits(data)).toEqual([1, 2, 3].map((page) => ({ day: '2026-03-10', page })))
  } finally {
    await app.close().catch(() => undefined)
    await rm(data, { recursive: true, force: true })
  }
})

test('an EPUB records its location after it rests, and a later chapter adds another', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-visits-epub-'))
  const app = await launch(data, NOW)

  try {
    const window = await app.firstWindow()
    const errors = collectErrors(window)

    await importThroughDialog(app, resolve('tests/fixtures/garden.epub'))
    await window.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expectEpubHeading(window, 'El umbral')

    await expect.poll(() => visits(data).length).toBe(1)

    await window.getByRole('button', { name: 'Mostrar panel' }).click()
    await window.getByRole('tab', { name: 'Contenido' }).click()

    await window
      .getByRole('navigation', { name: 'Tabla de contenidos' })
      .getByRole('button', { name: 'El jardín', exact: true })
      .click()

    await expectEpubHeading(window, 'El jardín')
    await expect.poll(() => visits(data).length).toBe(2)

    const [first, second] = visits(data)

    expect(first.page).toBeGreaterThanOrEqual(1)
    expect(second.page).toBeGreaterThan(first.page)
    expect([first.day, second.day]).toEqual(['2026-03-10', '2026-03-10'])

    expect(errors).toEqual([])
  } finally {
    await app.close().catch(() => undefined)
    await rm(data, { recursive: true, force: true })
  }
})

import { test, expect } from '@playwright/test'
import { mkdtemp, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors, expectEpubHeading } from './helpers'

test('EPUB import, pagination, TOC, and exact CFI survive source deletion and relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-epub-'))
  const source = join(data, 'source.epub')

  await copyFile(resolve('tests/fixtures/garden.epub'), source)
  let app = await launch(data)

  try {
    let window = await app.firstWindow()
    const errors = collectErrors(window)

    await importThroughDialog(app, source)
    await expect(window.getByRole('heading', { name: 'El jardín de las palabras' })).toBeVisible()

    await rm(source)
    await window.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expect(window.getByRole('button', { name: 'Siguiente' })).toBeEnabled()
    await expectEpubHeading(window, 'El umbral')

    const firstCfi = await window.locator('.epub-content').getAttribute('data-cfi')

    await window.getByRole('button', { name: 'Siguiente' }).click()
    await expect(window.locator('.epub-content')).not.toHaveAttribute('data-cfi', firstCfi ?? '')
    await window.getByRole('button', { name: 'Anterior' }).click()
    await expect(window.locator('.epub-content')).toHaveAttribute('data-cfi', firstCfi ?? '')

    await window.getByRole('button', { name: 'Mostrar panel' }).click()
    await window.getByRole('tab', { name: 'Contenido' }).click()

    await window
      .getByRole('navigation', { name: 'Tabla de contenidos' })
      .getByRole('button', { name: 'El jardín', exact: true })
      .click()

    await expectEpubHeading(window, 'El jardín')
    await window.screenshot({ path: 'tests/e2e/screenshots/epub-reader.png' })

    await window.getByRole('button', { name: 'Mostrar panel' }).click()
    await window.getByRole('button', { name: 'Siguiente' }).click()

    await expect
      .poll(() => window.locator('.epub-content').getAttribute('data-cfi'))
      .not.toBe(firstCfi)

    const savedCfi = await window.locator('.epub-content').getAttribute('data-cfi')

    expect(savedCfi).toMatch(/^epubcfi/)
    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    window = await app.firstWindow()
    const reopenedErrors = collectErrors(window)

    await window.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expect(window.getByRole('button', { name: 'Siguiente' })).toBeEnabled()
    await expect(window.locator('.epub-content')).toHaveAttribute('data-cfi', savedCfi ?? '')
    expect(reopenedErrors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

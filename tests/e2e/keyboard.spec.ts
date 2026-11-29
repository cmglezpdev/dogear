import { test, expect } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, importThroughDialog, collectErrors, selectWithMouse } from './helpers'

test('reader controls support keyboard tabs, colour choices, tools and popover dismissal', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-keyboard-'))
  const app = await launch(data)

  try {
    const page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/walk.pdf'))
    await page.getByRole('button', { name: /Un paseo entre páginas/ }).click()
    const phrase = page
      .locator('[data-page="1"] .textLayer')
      .getByText('Pagina 1: El jardin de las palabras', { exact: true })

    await expect(phrase).toBeVisible()

    await page.getByRole('button', { name: 'Mostrar panel' }).click()
    const notes = page.getByRole('tab', { name: /^Notas/ })

    await notes.focus()
    await notes.press('ArrowRight')

    await expect(page.getByRole('tab', { name: 'Contenido' })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    await page.keyboard.press('ArrowLeft')
    await expect(notes).toHaveAttribute('aria-selected', 'true')

    const filter = page.getByRole('radiogroup', { name: 'Filtrar por color', exact: true })
    const all = filter.getByRole('radio', { name: 'Todos', exact: true })
    const blue = filter.getByRole('radio', { name: 'Azul', exact: true })

    await all.focus()
    await all.press('End')
    await expect(blue).toBeFocused()
    await blue.press('Space')
    await expect(blue).toHaveAttribute('aria-checked', 'true')
    await blue.press('Home')
    await expect(all).toBeFocused()
    await all.press('Space')
    await expect(all).toHaveAttribute('aria-checked', 'true')
    await expect(blue).toHaveAttribute('aria-checked', 'false')

    const note = page.getByRole('radio', { name: 'Nota adhesiva', exact: true })
    const pen = page.getByRole('radio', { name: 'Lápiz', exact: true })
    const eraser = page.getByRole('radio', { name: 'Borrador', exact: true })

    await note.focus()
    await note.press('ArrowRight')
    await expect(pen).toBeFocused()
    await pen.press('Space')
    await expect(pen).toHaveAttribute('aria-checked', 'true')
    await pen.press('ArrowRight')
    await expect(eraser).toBeFocused()
    await eraser.press('Space')
    await expect(eraser).toHaveAttribute('aria-checked', 'true')
    await eraser.press('Space')
    await expect(eraser).toHaveAttribute('aria-checked', 'false')
    await expect(page.locator('.pdf-scroll')).toHaveAttribute('data-current-page', '1')

    await selectWithMouse(page, phrase)
    const popover = page.getByRole('dialog', { name: 'Editar nota' })

    await expect(popover).toBeVisible()
    await popover.getByRole('button', { name: 'Comentar', exact: true }).focus()
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)

    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  launch,
  importThroughDialog,
  collectErrors,
  expectEpubHeading,
  selectWithMouse,
  clickText,
} from './helpers'

async function selectHeading(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      for (const frame of page.frames()) {
        if (!frame.url().startsWith('blob:')) continue

        const heading = frame.getByRole('heading', { name: 'El umbral', exact: true })

        if (!(await heading.isVisible().catch(() => false))) continue

        try {
          await selectWithMouse(page, heading)

          return true
        } catch {
          /* Foliate can replace a frame during reflow. */
        }
      }

      return false
    })
    .toBe(true)
}

test('EPUB highlights retain their range and comment through reflow and relaunch', async () => {
  const data = await mkdtemp(join(tmpdir(), 'dogear-epub-marks-'))
  let app = await launch(data)

  try {
    let page = await app.firstWindow()
    const errors = collectErrors(page)

    await importThroughDialog(app, resolve('tests/fixtures/garden.epub'))
    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expectEpubHeading(page, 'El umbral')
    await expect(page.getByRole('radio', { name: 'Pen', exact: true })).toHaveCount(0)

    await selectHeading(page)
    await page.getByRole('button', { name: 'Add comment', exact: true }).click()

    await page
      .getByRole('dialog', { name: 'Edit note' })
      .getByRole('radio', { name: 'Blue', exact: true })
      .click()

    await page.getByRole('textbox', { name: 'Comment' }).fill('La entrada al jardín')
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].setSize(1050, 780)
    })

    await expectEpubHeading(page, 'El umbral')

    // Real click reaches Foliate's overlayer hit testing after reflow.
    await expect
      .poll(async () => {
        for (const frame of page.frames()) {
          const heading = frame.getByRole('heading', { name: 'El umbral', exact: true })

          if (!(await heading.isVisible().catch(() => false))) continue

          try {
            await clickText(page, heading)

            return true
          } catch {
            /* Replaced section frame. */
          }
        }

        return false
      })
      .toBe(true)

    await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveText('La entrada al jardín')

    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Show panel' }).click()
    await expect(page.locator('.note-item')).toContainText('El umbral')

    await expect(
      page.locator('.note-item').getByRole('radio', { name: 'Blue', exact: true }),
    ).toHaveAttribute('aria-checked', 'true')

    await expect(page.locator('body')).not.toContainText(
      /Key idea|Important|Example or fact|To review|Meaning/i,
    )

    await expect(page.locator('.note-item .rich-text-content')).toHaveText('La entrada al jardín')

    await page.getByRole('tab', { name: 'Contents' }).click()

    await page
      .getByRole('navigation', { name: 'Table of contents' })
      .getByRole('button', { name: 'El jardín', exact: true })
      .click()

    await expectEpubHeading(page, 'El jardín')

    await page.getByRole('tab', { name: /^Notes/ }).click()

    await page
      .locator('.note-item')
      .getByRole('button', { name: /^Go to/ })
      .click()

    await expectEpubHeading(page, 'El umbral')

    await page.getByRole('button', { name: 'Sticky note', exact: true }).click()
    await page.getByRole('textbox', { name: 'Comment', exact: true }).fill('Una nota al margen')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.note-item')).toHaveCount(2)

    await expect
      .poll(async () => {
        for (const frame of page.frames()) {
          const heading = frame.getByRole('heading', { name: 'El umbral', exact: true })

          // boundingBox waits for the element, so check visibility first or the main frame stalls the poll.
          if (!(await heading.isVisible().catch(() => false))) continue

          try {
            const box = await heading.boundingBox()

            if (!box) continue

            const offset = await heading.evaluate((element) => {
              const range = document.createRange()

              range.selectNodeContents(element)
              const glyph = range.getBoundingClientRect()
              const box = element.getBoundingClientRect()

              return { x: glyph.x - box.x - 13, y: glyph.y - box.y + 9 }
            })

            await page.mouse.click(box.x + offset.x, box.y + offset.y)

            return true
          } catch {
            /* Replaced section frame. */
          }
        }

        return false
      })
      .toBe(true)

    await expect(page.getByRole('textbox', { name: 'Comment', exact: true })).toHaveText(
      'Una nota al margen',
    )

    await page.getByRole('button', { name: 'Close', exact: true }).click()

    await expect(
      page.locator('.note-item').filter({ hasText: 'Sticky note' }).locator('.rich-text-content'),
    ).toHaveText('Una nota al margen')

    await page.screenshot({ path: 'tests/e2e/screenshots/epub-marks.png' })
    expect(errors).toEqual([])

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()

    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await expectEpubHeading(page, 'El umbral')

    await expect
      .poll(async () => {
        for (const frame of page.frames()) {
          const heading = frame.getByRole('heading', { name: 'El umbral', exact: true })

          if (!(await heading.isVisible().catch(() => false))) continue

          try {
            await clickText(page, heading)

            return true
          } catch {
            /* Replaced section frame. */
          }
        }

        return false
      })
      .toBe(true)

    await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveText('La entrada al jardín')

    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Show panel' }).click()
    await expect(page.locator('.note-item')).toHaveCount(2)

    await page
      .locator('.note-item')
      .filter({ hasText: 'Sticky note' })
      .getByRole('button', { name: 'Delete note' })
      .click()

    await expect(page.locator('.note-item')).toHaveCount(1)

    await app.close()
    app = await launch(data)
    page = await app.firstWindow()
    await page.getByRole('button', { name: /El jardín de las palabras/ }).click()
    await page.getByRole('button', { name: 'Show panel' }).click()
    await expect(page.locator('.note-item')).toHaveCount(1)
    await expect(page.locator('.note-item')).toContainText('El umbral')
  } finally {
    await app.close()
    await rm(data, { recursive: true, force: true })
  }
})

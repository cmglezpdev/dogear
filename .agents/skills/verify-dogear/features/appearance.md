# Appearance

A reader chooses how the app and the book look, independently of the system setting: an app theme (system, light, dark), a reading theme for the open book (auto, light, sepia, dark, high contrast) and, for an EPUB, the font, size, line height and margins. One global record holds the choice and survives a relaunch.

## Sub-features

- `appearance-app-theme` switches the whole app between system, light and dark.
- `appearance-reading-theme` recolours the open PDF or EPUB, and `Auto` follows the app theme.
- `appearance-epub-text` changes an EPUB's font, size, line height and margins in place, keeping the position.
- `appearance-marks` keeps highlights, ink and sticky notes visible on every reading theme.
- `appearance-persist` restores every choice after a relaunch.

## How to get to it (user POV)

- Choose `Appearance` (palette icon) at the right of the top bar. It is there in the library, in statistics and in a reader.
- `App theme` is always shown. `Reading theme` appears when a book is open. `Text` appears only for an EPUB.

## Driving it with control-dogear

Preconditions:

- `tests/fixtures/walk.pdf` and `tests/fixtures/garden.epub` are imported. The harness window emulates a light system theme, so the app theme is proved by the stored record and by what is drawn, not by `matchMedia`.
- An empty `settings` table means defaults: `dg db "SELECT count(*) AS n FROM settings"` is `0` until the first choice.

- **App theme.** Run `dg click --role button --name Appearance`, then `dg click --in '[role=radiogroup][aria-label="App theme"]' --role radio --name Dark --exact`. Run `dg screenshot --path appearance/01-app-dark.png`: the top bar, library and popover are dark. Run `dg db "SELECT value FROM settings"`: it holds `"appTheme":"dark"`.
- **Reading theme of a PDF.** Open the PDF card, choose `Appearance`, then `dg click --in '[role=radiogroup][aria-label="Reading theme"]' --role radio --name Sepia`. Close the popover with `dg press --key Escape`. Run `dg screenshot --path appearance/02-pdf-sepia.png`: the pages are cream with dark brown text, the text can still be selected (`dg select-text --css '[data-page="1"] .textLayer span'`). `Light` restores the white page. The stored value holds `"readingTheme":"sepia"`.
- **Reading theme of an EPUB.** Open the EPUB card, repeat the step with `Dark` in the `Reading theme` group, then `dg screenshot --path appearance/03-epub-dark.png`: the text and the area around it are dark. Run `dg get --css .epub-content --attr data-cfi` before and after: the CFI starts the same.
- **EPUB text.** In the popover run `dg click --role button --name "Increase font size"` three times, then `dg get --in '[role=dialog]' --text "22 px"` finds the new size. The text on screen is larger and the chapter heading is still visible (`dg wait --frame epub --role heading --name "El umbral" --exact`). `Narrow` and `Wide` margins change the column width.
- **Marks.** On each theme, create a highlight (`dg select-text`, then `Yellow` in `Edit note`), a sticky note and a pen stroke, and run `dg screenshot`. The highlight stays tinted yellow, text on it stays readable, and the note and the stroke stay visible. Dark and high contrast screen the highlight (lighter), light and sepia multiply it (darker).
- **Relaunch.** Run `dg relaunch`, open the book: the theme, the font size and the position are back. Run `dg db "SELECT value FROM settings"` and `dg errors`.

## Gotchas

- The popover closes on `Escape`. A press while it animates closed can miss the trigger, so wait with `dg wait --role dialog --state hidden` before opening it again.
- Radix toggle groups are `radiogroup` and `radio` to the accessibility tree, not `group` and `button`. Two groups hold a `Dark`, so scope the click with `--in '[role=radiogroup][aria-label="App theme"]'` or `"Reading theme"`.
- `matchMedia('(prefers-color-scheme: dark)')` stays light under the harness's emulation. A script that needs it drops the emulation first: `await page.emulateMedia({ colorScheme: null })` inside `dg run`, as `useAppColorScheme` does in `tests/e2e/helpers.ts`.
- The Foliate area around an EPUB takes the theme background from `--theme-bg-color` in the injected stylesheet. A screenshot taken before the restyle shows the old colour for a moment.
- PDF recolouring is `recolourPage` (`src/renderer/src/readers/pdfRecolour.ts`), run on the rendered pixels. It skips the image areas PDF.js records, so an image stays as drawn; a scanned PDF, which is one image per page, therefore keeps its paper. The E2E test builds a PDF with an image to check this.
- A blended highlight differs from the sRGB maths by a few levels on a wide-gamut display. Compare by nearness, not equality.

# Appearance

A reader chooses how the app and the book look, independently of the system setting: an app theme (system, light, dark), an app colour (olive, graphite, rose, amber, emerald, cyan, blue, violet), a reading theme for the open book (auto, light, sepia, dark, high contrast) with Contrast and Brightness sliders on top of it and, for an EPUB, the font, size, line height and margins. One global record holds the choice and survives a relaunch.

## Sub-features

- `appearance-app-theme` switches the whole app between system, light and dark.
- `appearance-app-color` retints the whole app; each colour works in light and dark.
- `appearance-reading-adjust` lowers the text contrast and the page brightness of any reading theme.
- `appearance-reading-theme` recolours the open PDF or EPUB, and `Auto` follows the app theme.
- `appearance-epub-text` changes an EPUB's font, size, line height and margins in place, keeping the position.
- `appearance-marks` keeps highlights, ink and sticky notes visible on every reading theme.
- `appearance-persist` restores every choice after a relaunch.

## How to get to it (user POV)

- Choose `Appearance` (palette icon) at the right of the top bar. It is there in every view: the library, statistics, a reader, Settings and About.
- `App theme` and `Color` are always shown. `Reading theme`, with its `Contrast` and `Brightness` sliders, appears when a book is open. `Text` appears only for an EPUB.

## Driving it with control-dogear

Preconditions:

- `tests/fixtures/walk.pdf` and `tests/fixtures/garden.epub` are imported. The harness window emulates a light system theme, so the app theme is proved by the stored record and by what is drawn, not by `matchMedia`.
- An empty `settings` table means defaults: `dg db "SELECT count(*) AS n FROM settings"` is `0` until the first choice.

- **App theme.** Run `dg click --role button --name Appearance`, then `dg click --in '[role=radiogroup][aria-label="App theme"]' --role radio --name Dark --exact`. Run `dg db "SELECT value FROM settings"`: it holds `"appTheme":"dark"`. The window still draws light, because the harness emulates a light system theme. To see the dark app, drop the emulation with the `dg run` script in Gotchas, then run `dg screenshot --path appearance/01-app-dark.png`: the top bar, library and popover are dark. A relaunch brings the emulation back.
- **App colour.** In the popover run `dg click --in '[role=radiogroup][aria-label="Color"]' --role radio --name Rose --exact`. Run `dg screenshot --path appearance/00-rose.png`: the surfaces, the selected option and the progress bars take a rose tint (in the light scheme the Import button stays near black), and each option in the popover shows a circle of its own colour. `dg get --css html --attr data-color` is `rose`, and `dg db "SELECT value FROM settings"` holds `"appColor":"rose"`. After `dg relaunch` the first screen is already rose. `Graphite` has no tint at all and its dark surfaces are near black.
- **Reading theme of a PDF.** Open the PDF card, choose `Appearance`, then `dg click --in '[role=radiogroup][aria-label="Reading theme"]' --role radio --name Sepia`. Close the popover with `dg press --key Escape`. Run `dg screenshot --path appearance/02-pdf-sepia.png`: the pages are cream with dark brown text, the text can still be selected (`dg select-text --css '[data-page="1"] .textLayer span' --nth 1` opens `Edit note`; close it with `dg press --key Escape`). `Light` restores the white page. The stored value holds `"readingTheme":"sepia"`.
- **Reading theme of an EPUB.** Open the EPUB card, repeat the step with `Dark` in the `Reading theme` group, then `dg screenshot --path appearance/03-epub-dark.png`: the text and the area around it are dark. Run `dg get --css .epub-content --attr data-cfi` before and after: the CFI starts the same.
- **Contrast and brightness.** Open a book, choose `Dark`, then focus the slider (`dg click --role slider --name Contrast`) and press `Home`: the text turns grey but stays readable, and an EPUB keeps its position. `PageUp` adds 10%. `Brightness` at 0% makes a dark page pure black; on a light theme it only dims the page. A PDF changes when the slider is released. `dg db "SELECT value FROM settings"` holds `readingContrast` and `readingBrightness`.
- **EPUB text.** In the popover run `dg click --role button --name "Increase font size"` three times, then `dg get --in '[role=dialog]' --text "22 px"` finds the new size. The text on screen is larger and the chapter heading is still visible (`dg wait --frame epub --role heading --name "El umbral" --exact`). `Narrow` and `Wide` margins change the column width.
- **Marks.** On each theme, create a highlight (`dg select-text`, then `Yellow` in `Edit note`), a sticky note and, in a PDF, a pen stroke, and run `dg screenshot`. An EPUB has no pen. The highlight stays tinted yellow, text on it stays readable, and the note and the stroke stay visible. Dark and high contrast screen the highlight (lighter), light and sepia multiply it (darker).
- **Relaunch.** Run `dg relaunch`, open the book: the theme, the font size and the position are back. Run `dg db "SELECT value FROM settings"` and `dg errors`.

## Gotchas

- The popover closes on `Escape`. A press while it animates closed can miss the trigger, so wait with `dg wait --role dialog --state hidden` before opening it again.
- Radix toggle groups are `radiogroup` and `radio` to the accessibility tree, not `group` and `button`. Two groups hold a `Dark`, so scope the click with `--in '[role=radiogroup][aria-label="App theme"]'` or `"Reading theme"`.
- `matchMedia('(prefers-color-scheme: dark)')` stays light under the harness's emulation. The app theme is not drawn either until the emulation is dropped, as `useAppColorScheme` does in `tests/e2e/helpers.ts`. Save `export default async ({ page }) => { await page.emulateMedia({ colorScheme: null }) }` as a script in the scratchpad and run it with `dg run <script.mjs>`. It lasts until the next relaunch.
- The Foliate area around an EPUB takes the theme background from `--theme-bg-color` in the injected stylesheet. A screenshot taken before the restyle shows the old colour for a moment.
- The sliders are Radix sliders: the thumb is the `slider` role, and keyboard keys (`Home`, `End`, `PageUp`, arrows) commit as well as move, so a script need not drag.
- Colour tokens are `oklch()`, so `getComputedStyle` returns them as written. Convert through a canvas (`elementRgb` and `tokenRgb` in `tests/e2e/helpers.ts`) before comparing.
- PDF recolouring is `recolourPage` (`src/renderer/src/readers/pdfRecolour.ts`), run on the rendered pixels. It skips the image areas PDF.js records, so an image stays as drawn; a scanned PDF, which is one image per page, therefore keeps its paper. The E2E test builds a PDF with an image to check this.
- A blended highlight differs from the sRGB maths by a few levels on a wide-gamut display. Compare by nearness, not equality.

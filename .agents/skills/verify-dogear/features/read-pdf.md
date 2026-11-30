# Read a PDF

A reader opens a PDF from the library, scrolls or jumps through its pages with selectable text, zooms, and finds the book on the same page the next time the app starts.

## Sub-features

- `pdf-open` opens the book on its saved page with rendered pages and a text layer.
- `pdf-jump` goes to a page typed in the page field.
- `pdf-keys` turns pages with Arrow Left and Right and Page Up and Down, and jumps with Home and End.
- `pdf-buttons` turns pages with `Previous page` and `Next page`.
- `pdf-zoom` changes zoom with `Zoom out`, `Zoom in` and `Fit to width`.
- `pdf-progress` shows the percentage on the library card and restores the page after a relaunch.

## How to get to it (user POV)

- Choose the book's card in the library.
- In the reader toolbar, type a page number in `Go to page` and press Enter, or use the previous and next buttons.
- With focus in the page area, use the keyboard.

## Driving it with control-dogear

Preconditions:

- `tests/fixtures/walk.pdf` is imported: `dg import tests/fixtures/walk.pdf`, then `dg wait --role button --name "Un paseo entre páginas"`.

- **Open.** Choose the card. Run `dg click --role button --name "Un paseo entre páginas"`, then `dg wait --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`. The first page's text is visible and `dg get --css .pdf-scroll --attr data-current-page` reads `1`.
- **Transition.** Opening the card zooms it into the reader over about 500 ms while its cover swings open on a hinge (left edge on an odd page, right edge on an even one), and `Library` runs it back with the cover swinging shut; with `prefers-reduced-motion: reduce` the switch is instant. The harness always emulates reduced motion, so here the switch is instant and the animation cannot be seen. `tests/e2e/transition.spec.ts` covers it, so this map has no further recipe.
- **Rendered.** Run `dg wait --css 'canvas[data-rendered=true]' --nth 0` and `dg screenshot --path read-pdf/00-page-1.png`. The page is drawn, not blank.
- **Jump.** Go to page 5. Run `dg fill --role spinbutton --name "Go to page" --value 5`, `dg press --role spinbutton --name "Go to page" --key Enter`, then `dg wait --css '[data-current-page="5"]'`. `dg get --in '[data-page="5"] .textLayer' --text "Pagina 5: El jardin de las palabras" --exact` has `count` 1.
- **Keyboard.** Turn forward and back. Run `dg press --css .pdf-scroll --key ArrowRight`, `dg wait --css '[data-current-page="6"]'`, `dg press --key ArrowLeft`, `dg wait --css '[data-current-page="5"]'`.
- **Buttons.** Run `dg click --role button --name "Next page"`, `dg wait --css '[data-current-page="6"]'`, `dg click --role button --name "Previous page"`, `dg wait --css '[data-current-page="5"]'`.
- **Zoom.** Run `dg click --role button --name "Zoom in"`, then `dg click --role button --name "Fit to width"`. The percentage between the zoom buttons changes after each, and `data-current-page` stays `5`.
- **Proof of the action.** Run `dg screenshot --path read-pdf/01-page-5.png`.
- **Progress on the card.** Return to the library. Run `dg click --role button --name Library`, then `dg get --role button --name "Un paseo entre páginas"`. The card reads `57% read`.
- **Stored value.** Run `dg db "SELECT locator, progress FROM books WHERE format = 'pdf'"`. The locator is `{"kind":"pdf","page":5}` and progress is about `0.571`.
- **Relaunch.** Run `dg relaunch`, `dg get --role button --name "Un paseo entre páginas"` (still `57% read`), `dg click --role button --name "Un paseo entre páginas"`, then `dg wait --css '[data-current-page="5"]'`. Run `dg screenshot --path read-pdf/02-restored.png` and `dg errors`.

## Gotchas

- Progress is `(page - 1) / (pages - 1)`: page 5 of 8 is 57%, and page 1 is 0%.
- Keyboard page turns need focus in the page area. `dg press --css .pdf-scroll --key <key>` focuses it. While the page field has focus, the arrows edit the number instead.
- Only pages near the viewport are mounted. A `[data-page="N"]` far from the current page does not exist until you go there.
- The page number written to the database is debounced by 250 ms and flushed by `Library`, opening another book, and a normal quit. Query after one of those, not right after a jump.
- Staying on a page for about 3 s records a page visit. That belongs to [statistics](./stats.md), and it is why a slow run adds rows to `page_visits`.
- Fit-width in the default window is about 229%, so a page is taller than the window. This matters for pointer steps in [marks](./marks.md).
- Page turns inside a 500-page PDF and the mounted-canvas limit are covered by `tests/e2e/large-pdf.spec.ts`, which builds that file itself. This map has no recipe for them.

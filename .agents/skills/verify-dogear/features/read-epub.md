# Read an EPUB

A reader opens an EPUB, turns its pages, jumps through the table of contents, and returns to the exact passage after restarting the app.

## Sub-features

- `epub-open` opens the book at its saved position and shows the chapter text.
- `epub-turn` moves with `Anterior` and `Siguiente`.
- `epub-toc` jumps to a chapter from `Contenido` in the side panel.
- `epub-progress` shows `N% leído` in the toolbar and on the library card.
- `epub-restore` restores the same CFI after a relaunch.

## How to get to it (user POV)

- Choose the book's card in the library.
- Use `Anterior` and `Siguiente` under the text.
- Choose `Mostrar panel` in the top bar, then the `Contenido` tab, then a chapter.

## Driving it with control-dogear

Preconditions:

- `tests/fixtures/garden.epub` is imported: `dg import tests/fixtures/garden.epub`, then `dg wait --role button --name "El jardín de las palabras"`.

- **Open.** Choose the card. Run `dg click --role button --name "El jardín de las palabras"`, then `dg wait --frame epub --role heading --name "El umbral" --exact`. The first chapter's heading is visible inside the book.
- **Position.** Run `dg get --css .epub-content --attr data-cfi`. `data-cfi` starts with `epubcfi(`. Keep the value as the first position.
- **Next and previous.** Run `dg click --role button --name Siguiente`, then `dg get --css .epub-content --attr data-cfi`: the CFI differs from the first. Run `dg click --role button --name Anterior` and `dg wait --css .epub-content --attr data-cfi --value '<first CFI>'`.
- **Table of contents.** Run `dg click --role button --name "Mostrar panel"`, `dg click --role tab --name Contenido`, and `dg get --role navigation --name "Tabla de contenidos"`: it lists `El umbral`, `El jardín`, `La vuelta`. Run `dg click --in 'nav[aria-label="Tabla de contenidos"]' --role button --name "El jardín" --exact`, then `dg wait --frame epub --role heading --name "El jardín" --exact`.
- **Proof of the action.** Run `dg screenshot --path read-epub/01-chapter.png`.
- **Saved position.** Run `dg get --css .epub-content --attr data-cfi` and keep it as the saved CFI. Run `dg click --role button --name Biblioteca`, then `dg db "SELECT locator, progress FROM books WHERE format = 'epub'"`. The locator is `{"kind":"epub","cfi":"<saved CFI>"}` and progress is above 0.
- **Relaunch.** Run `dg relaunch`, `dg click --role button --name "El jardín de las palabras"`, `dg wait --role button --name Siguiente`, then `dg wait --css .epub-content --attr data-cfi --value '<saved CFI>'`. Run `dg errors`.

## Gotchas

- Book text lives in Foliate's frames. A target without `--frame epub` never finds it, and `dg snapshot` shows only the chapter title, not the text.
- Foliate replaces its frames while it paginates. `--frame epub` retries across them for up to 10 s. A resize (`dg resize`) repaginates, so wait for the heading again afterwards.
- `Mostrar panel` is a toggle that stays open between books in one launch. Read `dg get --role button --name "Mostrar panel" --attr aria-expanded` before clicking it.
- `Siguiente` is disabled until the book has loaded. Wait for the heading or for the button before turning.
- Keyboard page turns are not in this map. `dg press --key ArrowRight` with focus in the side panel did not move the book, and no E2E test drives them. Report them as not verified until a recipe that puts focus inside the book exists.
- EPUB pages are Foliate's approximate locations. The statistics table marks them with `≈`.

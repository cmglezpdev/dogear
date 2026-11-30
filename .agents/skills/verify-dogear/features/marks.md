# Notes and marks

A reader highlights selected text in one of four colours, comments on it, pins sticky notes, draws ink on PDF pages, and manages every mark from the `Notas` tab of the side panel. Each edit is saved at once.

## Sub-features

- `mark-highlight` highlights a text selection in a PDF or an EPUB.
- `mark-comment` adds or edits the comment of a highlight. Comments are rich text, stored as Markdown.
- `mark-rich-text` formats a comment with the toolbar (`Negrita`, `Cursiva`, `Código`, `Lista`, `Lista numerada`, `Cita`, `Título`, `Enlace`), shortcuts and Markdown input rules, and renders it read-only in the panel.
- `mark-sticky` pins a sticky note to a PDF point or to the current EPUB position.
- `mark-ink` draws, undoes and erases ink strokes on a PDF page.
- `mark-panel` lists marks in reading order, searches quotes and comments without case or accents, combines search with the colour filter, edits, jumps to a mark and deletes.
- `mark-colors` changes a mark's colour from the panel and picks the ink colour.
- `mark-count` shows the note count on the library card.

## How to get to it (user POV)

- Select text with the mouse in an open book. The `Editar nota` popover appears.
- Click an existing highlight to reopen that popover.
- Choose `Nota adhesiva`, `Lápiz` or `Borrador` in the PDF toolbar. An EPUB has only `Nota adhesiva`.
- Choose `Mostrar panel` in the top bar. The `Notas` tab holds the list and the colour filter. Each note has its own row of colour circles.
- Choose `Lápiz`. The `Color de tinta` circles appear in the PDF toolbar.

## Driving it with control-dogear

Preconditions:

- `walk.pdf` is imported and open on page 1: `dg click --role button --name "Un paseo entre páginas"`, then `dg wait --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`.
- The book has no marks: `dg db "SELECT count(*) AS n FROM annotations"` is `0`.

- **Highlight.** Select the line and pick yellow. Run `dg select-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, `dg wait --role dialog --name "Editar nota"`, `dg click --in '[aria-label="Colores"]' --role radio --name Amarillo --exact`, then `dg wait --css .pdf-highlight --count 1`. Picking the colour creates the highlight and closes the popover.
- **Comment.** Click the highlight and write. Run `dg click-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, `dg fill --role textbox --name Comentario --exact --value "Un comienzo para recordar"`, then `dg click --role button --name Guardar --exact`.
- **Rich text.** Click the highlight again, select the comment and format it. Run `dg click-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, `dg press --key ControlOrMeta+a --role textbox --name Comentario --exact`, `dg click --role button --name Negrita --exact`, then `dg wait --role button --name Negrita --exact --attr aria-pressed --value true`. For a link, keep the selection, run `dg click --role button --name Enlace --exact`, `dg fill --role textbox --name "Dirección del enlace" --value https://example.com/lectura` and `dg press --key Enter --role textbox --name "Dirección del enlace"`. Then `dg click --role button --name Guardar --exact`. `dg db "SELECT body FROM annotations"` is `[**Un comienzo para recordar**](https://example.com/lectura)`.
- **Stored highlight.** Run `dg db "SELECT color, locator, body, mark FROM annotations"`. One row has `yellow`, `{"kind":"pdf","page":1}`, the comment, and a `mark` of type `highlight` with the quote and `rects` in 0..1.
- **Sticky note.** Run `dg click --role radio --name "Nota adhesiva" --exact`, `dg click-at --css '[data-page="1"]' --at 0.78,0.36`, `dg fill --role textbox --name Comentario --exact --value "Volver a esta idea"`, `dg click --role button --name Guardar --exact`, then `dg wait --css .pdf-note-marker --count 1`. The marker is the button `Abrir nota adhesiva: Volver a esta idea`.
- **Ink.** Run `dg click --role radio --name "Lápiz" --exact`, `dg drag --css '[data-page="1"]' --from 0.2,0.3 --to 0.5,0.35`, `dg wait --css .ink-stroke --count 1`, `dg drag --css '[data-page="1"]' --from 0.25,0.4 --to 0.55,0.4`, then `dg wait --css .ink-stroke --count 2`.
- **Ink colour.** With `Lápiz` still on, run `dg click --in '[aria-label="Color de tinta"]' --role radio --name Rojo --exact`, then `dg wait --in '[aria-label="Color de tinta"]' --role radio --name Rojo --exact --attr aria-checked --value true`.
- **Undo.** Run `dg click --role button --name "Deshacer último trazo"`, then `dg wait --css .ink-stroke --count 1`.
- **Erase.** Run `dg click --role radio --name "Borrador" --exact`, draw across the stroke with `dg drag --css '[data-page="1"]' --from 0.32,0.28 --to 0.32,0.38`, then `dg wait --css .ink-stroke --count 0`. Run `dg click --role radio --name "Borrador" --exact` again to switch the tool off.
- **Panel.** Run `dg click --role button --name "Mostrar panel"`, then `dg get --css .note-item --nth 0`. The first item holds `Página 1`, the quote and the comment, rendered read-only: `dg get --in .note-item --role link --name "Un comienzo para recordar" --attr href` is `https://example.com/lectura`, and `dg get --in .note-item --css strong --nth 0` has the comment text. To edit it, run `dg click --in .note-item --role button --name "Editar comentario" --nth 0`, `dg fill --in .note-item --role textbox --name "Comentario de la nota" --value "Un comienzo revisado"`, `dg click --in .note-item --role button --name "Guardar comentario"`, then `dg wait --in .note-item --text "Un comienzo revisado"`. The stored `body` is `[**Un comienzo revisado**](https://example.com/lectura)`.
- **Filter.** Run `dg click --in '[aria-label="Filtrar por color"]' --role radio --name Azul --exact`, `dg wait --css .note-item --count 0`, then `dg click --in '[aria-label="Filtrar por color"]' --role radio --name Todos --exact`. Every note is listed again.
- **Search.** Run `dg fill --role searchbox --name "Buscar en las notas" --value "JARDIN"`, then `dg wait --css .note-item --count 1`. The highlight matches its quote, and the `Notas` badge reads `1`. Run `dg click --in '[aria-label="Filtrar por color"]' --role radio --name Azul --exact`, then `dg wait --css .note-item --count 0`. Search and colour combine. Choose `Todos` again, run `dg fill --role searchbox --name "Buscar en las notas" --value "inexistente"`, then `dg wait --text "Ninguna nota coincide con la búsqueda."`. Clear with `dg fill --role searchbox --name "Buscar en las notas" --value ""`, then `dg wait --css .note-item --count 2`. Every note is listed again.
- **Jump.** Go to page 7 (see [Read a PDF](./read-pdf.md)), then run `dg click --in .note-item --role button --name '/^Ir a/' --nth 0`, `dg wait --css '[data-current-page="1"]'` and `dg wait --css .pdf-highlight.mark-flash`.
- **Note colour.** Run `dg click --in .note-item --role radio --name Verde --exact --nth 0`, then `dg db "SELECT color FROM annotations WHERE mark LIKE '%highlight%'"`. The row has `green`, and the highlight on the page turns green.
- **No meanings.** Run `dg db "SELECT name FROM sqlite_master WHERE name = 'color_labels'"`. It returns no rows, and no control mentions `Significado`.
- **Proof.** Run `dg screenshot --path marks/01-pdf-marks.png`, then `dg click --role button --name Biblioteca` and `dg get --role button --name "Un paseo entre páginas"`: the card reads `2 notas`.
- **Relaunch.** Run `dg relaunch`, open the book, and run `dg wait --css .pdf-highlight --count 1` and `dg wait --css .pdf-note-marker --count 1`.
- **Delete.** Open the panel and run `dg click --in .note-item --role button --name "Eliminar nota" --nth 0`, then `dg wait --css .pdf-highlight --count 0`. `dg db "SELECT count(*) AS n FROM annotations"` drops by one. Run `dg errors`.
- **EPUB highlight.** With `garden.epub` open, run `dg select-text --frame epub --role heading --name "El umbral" --exact`, `dg wait --role dialog --name "Editar nota"`, `dg click --role button --name Comentar --exact`, `dg fill --role textbox --name Comentario --exact --value "La entrada al jardín"`, then `dg click --role button --name Guardar --exact`. `dg db "SELECT locator, mark FROM annotations"` shows a range CFI and the quote `El umbral`, with no `rects`. Reopen it with `dg click-text --frame epub --role heading --name "El umbral" --exact`.
- **EPUB sticky note.** Run `dg click --role button --name "Nota adhesiva" --exact`, fill `Comentario` and choose `Guardar` as above, then `dg wait --css .note-item --count 2` with the panel open.

## Gotchas

- The mouse cannot reach a point outside the window. At fit-width a PDF page is taller than the window, so keep `--at`, `--from` and `--to` in the top half of `[data-page="1"]`. The harness refuses a point outside the window instead of drawing nothing.
- The pen overlay takes pointer events only while `Lápiz` or `Borrador` is on. Switch the tool off before selecting text, or the selection draws a stroke.
- `Comentario` also matches `Comentario de la nota` in the panel. Use `--exact` for the popover field, and `--in .note-item` for the panel field.
- The comment fields are rich-text editors, not inputs. `dg fill` replaces their text, but `dg get` and `dg wait --value` see no `value`: read their text, or the `body` column with `dg db`. The panel shows a comment read-only until `Editar comentario`.
- `dg fill` types over the whole comment and keeps the formatting of the text it replaces, and it does not run Markdown input rules. Format with the toolbar on a selection, or with `dg press --key ControlOrMeta+b`, and check the stored `body` with `dg db`.
- A link in a read-only comment opens the system browser. Do not click one in a verification run; read its `href` instead.
- A colour radio is named by its colour alone (`Verde`). The popover (`Colores`), the filter (`Filtrar por color`), every note (`Color de la nota`) and the ink picker (`Color de tinta`) each have one, so narrow the search with `--in`.
- `Nota adhesiva`, `Lápiz` and `Borrador` are radios in a PDF. In an EPUB, `Nota adhesiva` is a button, and the pen and eraser do not exist.
- An ink annotation holds all strokes of one page in one row, so the panel and the card count it as one note. A page with a highlight, a sticky note and ink shows `3 notas`.
- The sticky marker's name is `Abrir nota adhesiva: Sin comentario` when the note is empty.
- A highlight's position is proven by geometry, not by the row alone. Compare the screenshot before and after `Aumentar zoom`: the colour must still cover the same words.

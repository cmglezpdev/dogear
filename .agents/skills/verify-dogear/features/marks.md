# Notes and marks

A reader highlights selected text in one of four colours, comments on it, pins sticky notes, draws ink on PDF pages, and manages every mark from the `Notas` tab of the side panel. Each edit is saved at once.

## Sub-features

- `mark-highlight` highlights a text selection in a PDF or an EPUB.
- `mark-comment` adds or edits the comment of a highlight.
- `mark-sticky` pins a sticky note to a PDF point or to the current EPUB position.
- `mark-ink` draws, undoes and erases ink strokes on a PDF page.
- `mark-panel` lists marks in reading order, filters by colour, edits, jumps to a mark and deletes.
- `mark-colors` renames the four colour meanings.
- `mark-count` shows the note count on the library card.

## How to get to it (user POV)

- Select text with the mouse in an open book. The `Editar nota` popover appears.
- Click an existing highlight to reopen that popover.
- Choose `Nota adhesiva`, `Lápiz` or `Borrador` in the PDF toolbar. An EPUB has only `Nota adhesiva`.
- Choose `Mostrar panel` in the top bar. The `Notas` tab holds the list, the colour filter and `Significado de los colores`.

## Driving it with control-dogear

Preconditions:

- `walk.pdf` is imported and open on page 1: `dg click --role button --name "Un paseo entre páginas"`, then `dg wait --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`.
- The book has no marks: `dg db "SELECT count(*) AS n FROM annotations"` is `0`.

- **Highlight.** Select the line and pick yellow. Run `dg select-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, `dg wait --role dialog --name "Editar nota"`, `dg click --role radio --name "Amarillo: Idea clave" --exact`, then `dg wait --css .pdf-highlight --count 1`. Picking the colour creates the highlight and closes the popover.
- **Comment.** Click the highlight and write. Run `dg click-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, `dg fill --role textbox --name Comentario --exact --value "Un comienzo para recordar"`, then `dg click --role button --name Guardar --exact`.
- **Stored highlight.** Run `dg db "SELECT color, locator, body, mark FROM annotations"`. One row has `yellow`, `{"kind":"pdf","page":1}`, the comment, and a `mark` of type `highlight` with the quote and `rects` in 0..1.
- **Sticky note.** Run `dg click --role radio --name "Nota adhesiva" --exact`, `dg click-at --css '[data-page="1"]' --at 0.78,0.36`, `dg fill --role textbox --name Comentario --exact --value "Volver a esta idea"`, `dg click --role button --name Guardar --exact`, then `dg wait --css .pdf-note-marker --count 1`. The marker is the button `Abrir nota adhesiva: Volver a esta idea`.
- **Ink.** Run `dg click --role radio --name "Lápiz" --exact`, `dg drag --css '[data-page="1"]' --from 0.2,0.3 --to 0.5,0.35`, `dg wait --css .ink-stroke --count 1`, `dg drag --css '[data-page="1"]' --from 0.25,0.4 --to 0.55,0.4`, then `dg wait --css .ink-stroke --count 2`.
- **Undo.** Run `dg click --role button --name "Deshacer último trazo"`, then `dg wait --css .ink-stroke --count 1`.
- **Erase.** Run `dg click --role radio --name "Borrador" --exact`, draw across the stroke with `dg drag --css '[data-page="1"]' --from 0.32,0.28 --to 0.32,0.38`, then `dg wait --css .ink-stroke --count 0`. Run `dg click --role radio --name "Borrador" --exact` again to switch the tool off.
- **Panel.** Run `dg click --role button --name "Mostrar panel"`, then `dg get --css .note-item --nth 0`. The first item holds `Página 1` and the quote. `dg get --in .note-item --role textbox --name "Comentario de la nota" --nth 0` has the comment as `value`.
- **Filter.** Run `dg click --role combobox --name "Filtrar por color"`, `dg click --role option --name "Azul: Para revisar" --exact`, `dg wait --css .note-item --count 0`, then pick `Todos los colores` the same way.
- **Jump.** Go to page 7 (see [Read a PDF](./read-pdf.md)), then run `dg click --in .note-item --role button --name '/^Ir a/' --nth 0`, `dg wait --css '[data-current-page="1"]'` and `dg wait --css .pdf-highlight.mark-flash`.
- **Colour meanings.** Run `dg click --role button --name "Significado de los colores"`, `dg fill --role textbox --name "Significado de verde" --value "Datos útiles"`, `dg click --role button --name "Guardar colores"`, then `dg db "SELECT labels FROM color_labels"`. The JSON has `"green":"Datos útiles"`.
- **Proof.** Run `dg screenshot --path marks/01-pdf-marks.png`, then `dg click --role button --name Biblioteca` and `dg get --role button --name "Un paseo entre páginas"`: the card reads `2 notas`.
- **Relaunch.** Run `dg relaunch`, open the book, and run `dg wait --css .pdf-highlight --count 1` and `dg wait --css .pdf-note-marker --count 1`.
- **Delete.** Open the panel and run `dg click --in .note-item --role button --name "Eliminar nota" --nth 0`, then `dg wait --css .pdf-highlight --count 0`. `dg db "SELECT count(*) AS n FROM annotations"` drops by one. Run `dg errors`.
- **EPUB highlight.** With `garden.epub` open, run `dg select-text --frame epub --role heading --name "El umbral" --exact`, `dg wait --role dialog --name "Editar nota"`, `dg click --role button --name Comentar --exact`, `dg fill --role textbox --name Comentario --exact --value "La entrada al jardín"`, then `dg click --role button --name Guardar --exact`. `dg db "SELECT locator, mark FROM annotations"` shows a range CFI and the quote `El umbral`, with no `rects`. Reopen it with `dg click-text --frame epub --role heading --name "El umbral" --exact`.
- **EPUB sticky note.** Run `dg click --role button --name "Nota adhesiva" --exact`, fill `Comentario` and choose `Guardar` as above, then `dg wait --css .note-item --count 2` with the panel open.

## Gotchas

- The mouse cannot reach a point outside the window. At fit-width a PDF page is taller than the window, so keep `--at`, `--from` and `--to` in the top half of `[data-page="1"]`. The harness refuses a point outside the window instead of drawing nothing.
- The pen overlay takes pointer events only while `Lápiz` or `Borrador` is on. Switch the tool off before selecting text, or the selection draws a stroke.
- `Comentario` also matches `Comentario de la nota` in the panel. Use `--exact` for the popover field, and `--in .note-item` for the panel field.
- The colour radio names include the meaning (`Verde: Ejemplo o dato`). After renaming a meaning, the name changes with it.
- `Nota adhesiva`, `Lápiz` and `Borrador` are radios in a PDF. In an EPUB, `Nota adhesiva` is a button, and the pen and eraser do not exist.
- An ink annotation holds all strokes of one page in one row, so the panel and the card count it as one note. A page with a highlight, a sticky note and ink shows `3 notas`.
- The sticky marker's name is `Abrir nota adhesiva: Sin comentario` when the note is empty.
- A highlight's position is proven by geometry, not by the row alone. Compare the screenshot before and after `Aumentar zoom`: the colour must still cover the same words.

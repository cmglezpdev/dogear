# Notes and marks

A reader highlights selected text in one of four colours, comments on it, pins sticky notes, draws ink on PDF pages, and manages every mark from the `Notes` tab of the side panel. Each edit is saved at once.

## Sub-features

- `mark-highlight` highlights a text selection in a PDF or an EPUB.
- `mark-comment` adds or edits the comment of a highlight. Comments are rich text, stored as Markdown.
- `mark-rich-text` formats a comment with the toolbar (`Bold`, `Italic`, `Code`, `Bullet list`, `Numbered list`, `Quote`, `Heading`, `Link`), shortcuts and Markdown input rules, and renders it read-only in the panel.
- `mark-sticky` pins a sticky note to a PDF point or to the current EPUB position.
- `mark-move` drags a PDF sticky note within its page and keeps its position after relaunch.
- `mark-ink` draws, undoes and erases ink strokes on a PDF page.
- `mark-ink-select` selects PDF ink by clicking it, opens its comment, and deletes it with the popover or Delete/Backspace while the reader has focus. Text selection can start on a stroke.
- `mark-panel` lists marks in reading order, searches quotes and comments without case or accents, combines search with the colour filter, edits, jumps to a mark and deletes.
- `mark-colors` changes a mark's colour from the panel and picks the ink colour.
- `mark-count` shows the note count on the library card.

## How to get to it (user POV)

- Select text with the mouse in an open book. The `Edit note` popover appears. Its `Translate` button is in [Translation](./translate.md).
- Click an existing highlight or, with no tool active, an ink stroke to reopen that popover.
- Drag a PDF sticky marker to move it on its page. Click it to open its comment.
- With ink selected, press Delete or Backspace in the reader to remove it, or Escape to deselect. The comment editor keeps normal text-editing keys.
- Choose `Sticky note`, `Pen` or `Eraser` in the PDF toolbar. An EPUB has only `Sticky note`.
- Choose `Show panel` in the top bar. The `Notes` tab holds the list and the colour filter. Each note has its own row of colour circles.
- Choose `Pen`. The `Ink color` circles appear in the PDF toolbar.

## Driving it with control-dogear

Preconditions:

- `walk.pdf` is imported and open on page 1: `dg click --css '.book-card:has-text("Un paseo entre páginas")'`, then `dg wait --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`.
- The book has no marks: `dg db "SELECT count(*) AS n FROM annotations"` is `0`.

- **Highlight.** Select the line and pick yellow. Run `dg select-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, `dg wait --role dialog --name "Edit note"`, `dg click --in '[aria-label="Colors"]' --role radio --name Yellow --exact`, then `dg wait --css .pdf-highlight --count 1`. Picking the colour creates the highlight and closes the popover.
- **Comment.** Click the highlight and write. Run `dg click-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, `dg fill --role textbox --name Comment --exact --value "A beginning to remember"`, then `dg click --role button --name Save --exact`.
- **Rich text.** Click the highlight again, select the comment and format it. Run `dg click-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, `dg press --key ControlOrMeta+a --role textbox --name Comment --exact`, `dg click --role button --name Bold --exact`, then `dg wait --role button --name Bold --exact --attr aria-pressed --value true`. For a link, keep the selection, run `dg click --role button --name Link --exact`, `dg fill --role textbox --name "Link address" --value https://example.com/lectura` and `dg press --key Enter --role textbox --name "Link address"`. Then `dg click --role button --name Save --exact`. `dg db "SELECT body FROM annotations"` is `[**A beginning to remember**](https://example.com/lectura)`.
- **Stored highlight.** Run `dg db "SELECT color, locator, body, mark FROM annotations"`. One row has `yellow`, `{"kind":"pdf","page":1}`, the comment, and a `mark` of type `highlight` with the quote and `rects` in 0..1.
- **Sticky note.** Run `dg click --role radio --name "Sticky note" --exact`, `dg click-at --css '[data-page="1"]' --at 0.78,0.36`, `dg fill --role textbox --name Comment --exact --value "Return to this idea"`, `dg click --role button --name Save --exact`, then `dg wait --css .pdf-note-marker --count 1`. The marker is the button `Open sticky note: Return to this idea`.
- **Move a sticky note.** With the note above saved and the popover closed, run `dg drag --css '[data-page="1"]' --from 0.78,0.36 --to 0.58,0.30`. The marker moves without opening `Edit note`. Run `dg db "SELECT mark FROM annotations WHERE json_extract(mark, '$.type') = 'note'"`: the point is near `0.58,0.30`, with both coordinates in 0..1. Capture `dg screenshot --path marks/02-note-moved.png`. A drag past an edge clamps to that edge. A click or a movement under 4 pixels still opens the note; press Enter on the marker to open it with the keyboard. After `dg relaunch` and reopening the book, the marker remains at the dropped point.
- **Ink.** Run `dg click --role radio --name "Pen" --exact`, `dg drag --css '[data-page="1"]' --from 0.2,0.3 --to 0.5,0.35`, `dg wait --css .ink-stroke --count 1`, `dg drag --css '[data-page="1"]' --from 0.25,0.4 --to 0.55,0.4`, then `dg wait --css .ink-stroke --count 2`.
- **Select ink.** After drawing, run `dg click --role radio --name "Pen" --exact` to switch it off, then `dg click-at --css '[data-page="1"]' --at 0.35,0.325`, `dg wait --css .ink-selection --count 1`, and `dg wait --role dialog --name "Edit note"`. The selected ink has a halo and the popover has `Delete`. Run `dg screenshot --path marks/03-ink-selected.png`, then `dg press --key Escape` and `dg wait --css .ink-selection --count 0`.
- **Ink comment and keyboard delete.** Click the stroke again, click `Comment` to focus it, run `dg fill --role textbox --name Comment --exact --value "A line to remember!"`, then `dg press --key Backspace --role textbox --name Comment --exact`. Only the final character disappears; the stroke remains. Save, reopen and read the comment. Press Escape, reopen the stroke and run `dg press --key Delete` without a target: the reader keeps focus when ink opens, and the stroke disappears. `dg db "SELECT body, mark FROM annotations WHERE json_extract(mark, '$.type') = 'ink'"` loses that row. Repeat with Backspace and the popover's Delete button on fresh strokes.
- **Text through ink.** Draw across the middle of `Pagina 1: El jardin de las palabras`, from the first glyph through part of the line. Switch Pen off, run `dg select-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`, then `dg wait --role dialog --name "Edit note"`. The selected quote includes the whole line even though the drag starts on ink. With a highlight underneath the stroke, a click on their overlap opens the ink comment; a click on the highlighted words away from ink opens the highlight.
- **Ink colour.** The `Ink color` circles show only while `Pen` is on, so run `dg click --role radio --name "Pen" --exact` first if it is off. Then run `dg click --in '[aria-label="Ink color"]' --role radio --name Red --exact`, then `dg wait --in '[aria-label="Ink color"]' --role radio --name Red --exact --attr aria-checked --value true`.
- **Undo.** Run `dg click --role button --name "Undo last stroke"`, then `dg wait --css .ink-stroke --count 1`.
- **Erase.** Run `dg click --role radio --name "Eraser" --exact`, draw across the stroke with `dg drag --css '[data-page="1"]' --from 0.32,0.28 --to 0.32,0.38`, then `dg wait --css .ink-stroke --count 0`. Run `dg click --role radio --name "Eraser" --exact` again to switch the tool off.
- **Panel.** Run `dg click --role button --name "Show panel"`, then `dg get --css .note-item --nth 0`. The first item holds `Page 1`, the quote and the comment, rendered read-only: `dg get --in .note-item --role link --name "A beginning to remember" --attr href` is `https://example.com/lectura`, and `dg get --in .note-item --css strong --nth 0` has the comment text. To edit it, run `dg click --in .note-item --role button --name "Edit comment" --nth 0`, `dg fill --in .note-item --role textbox --name "Note comment" --value "A revised beginning"`, `dg click --in .note-item --role button --name "Save comment"`, then `dg wait --in .note-item --text "A revised beginning"`. The stored `body` is `[**A revised beginning**](https://example.com/lectura)`.
- **Filter.** Run `dg click --in '[aria-label="Filter by color"]' --role radio --name Blue --exact`, `dg wait --css .note-item --count 0`, then `dg click --in '[aria-label="Filter by color"]' --role radio --name All --exact`. Every note is listed again.
- **Search.** Run `dg fill --role searchbox --name "Search notes" --value "JARDIN"`, then `dg wait --css .note-item --count 1`. The highlight matches its quote, and the `Notes` badge reads `1`. Run `dg click --in '[aria-label="Filter by color"]' --role radio --name Blue --exact`, then `dg wait --css .note-item --count 0`. Search and colour combine. Choose `All` again, run `dg fill --role searchbox --name "Search notes" --value "missing"`, then `dg wait --text "No notes match your search."`. Clear with `dg fill --role searchbox --name "Search notes" --value ""`, then `dg wait --css .note-item --count 2`. Every note is listed again.
- **Jump.** Go to page 7 (see [Read a PDF](./read-pdf.md)), then run `dg click --in .note-item --role button --name '/^Go to/' --nth 0`, `dg wait --css '[data-current-page="1"]'` and `dg wait --css .pdf-highlight.mark-flash`.
- **Note colour.** Run `dg click --in .note-item --role radio --name Green --exact --nth 0`, then `dg db "SELECT color FROM annotations WHERE mark LIKE '%highlight%'"`. The row has `green`, and the highlight on the page turns green.
- **No meanings.** Run `dg db "SELECT name FROM sqlite_master WHERE name = 'color_labels'"`. It returns no rows, and no control mentions `Meaning`.
- **Proof.** Run `dg screenshot --path marks/01-pdf-marks.png`, then `dg click --role button --name Library` and `dg get --css '.book-card:has-text("Un paseo entre páginas")'`: the card reads `2 notes`.
- **Relaunch.** Run `dg relaunch`, open the book, and run `dg wait --css .pdf-highlight --count 1` and `dg wait --css .pdf-note-marker --count 1`.
- **Delete.** Open the panel and run `dg click --in .note-item --role button --name "Delete note" --nth 0`, then `dg wait --css .pdf-highlight --count 0`. `dg db "SELECT count(*) AS n FROM annotations"` drops by one. Run `dg errors`.
- **EPUB highlight.** With `garden.epub` open, run `dg select-text --frame epub --role heading --name "El umbral" --exact`, `dg wait --role dialog --name "Edit note"`, `dg click --role button --name "Add comment" --exact`, `dg fill --role textbox --name Comment --exact --value "The garden entrance"`, then `dg click --role button --name Save --exact`. `dg db "SELECT locator, mark FROM annotations"` shows a range CFI and the quote `El umbral`, with no `rects`. Reopen it with `dg click-text --frame epub --role heading --name "El umbral" --exact`.
- **EPUB sticky note.** Run `dg click --role button --name "Sticky note" --exact`, fill `Comment` and choose `Save` as above, then `dg wait --css .note-item --count 2` with the panel open.

## Gotchas

- `Escape` closes the popover from the page and from its own controls, in a PDF and in an EPUB. A comment that is not saved is lost.
- The mouse cannot reach a point outside the window. At fit-width a PDF page is taller than the window, so keep `--at`, `--from` and `--to` in the top half of `[data-page="1"]`. The harness refuses a point outside the window instead of drawing nothing.
- The pen overlay takes pointer events only while `Pen` or `Eraser` is on. Switch the tool off before selecting text, or the selection draws a stroke.
- `Comment` also matches `Note comment` in the panel. Use `--exact` for the popover field, and `--in .note-item` for the panel field.
- The comment fields are rich-text editors, not inputs. `dg fill` replaces their text, but `dg get` and `dg wait --value` see no `value`: read their text, or the `body` column with `dg db`. The panel shows a comment read-only until `Edit comment`.
- `dg fill` types over the whole comment and keeps the formatting of the text it replaces, and it does not run Markdown input rules. Format with the toolbar on a selection, or with `dg press --key ControlOrMeta+b`, and check the stored `body` with `dg db`.
- A link in a read-only comment opens the system browser. Do not click one in a verification run; read its `href` instead.
- A colour radio is named by its colour alone (`Green`). The popover (`Colors`), the filter (`Filter by color`), every note (`Note color`) and the ink picker (`Ink color`) each have one, so narrow the search with `--in`.
- `Sticky note`, `Pen` and `Eraser` are radios in a PDF. In an EPUB, `Sticky note` is a button, and the pen and eraser do not exist.
- Each pen stroke is its own annotation row, so the panel and the card count every stroke as a note. A page with a highlight, a sticky note and two strokes shows `4 notes`. The recipe above reads `2 notes` only because it undoes and erases both strokes first. Selecting ink marks every stroke of its annotation.
- A horizontal SVG polyline has zero bounding-box height, so Playwright calls it hidden even when drawn. Check `.ink-stroke` and `.ink-selection` counts or attachment instead of visibility.
- Ink opens without focusing the comment editor. Click `Comment` before typing; Delete/Backspace in the viewport deletes the ink. Escape deselects from either place.
- The move and ink-selection recipes change the marks used by the original baseline steps. Run them as separate branches of the recipe, or recreate the marks before continuing the original counts.
- In a PDF, the sticky marker's name is `Open sticky note: <comment>`, or `Open sticky note: No comment` when the note is empty. In an EPUB it is always `Open sticky note`.
- In a PDF, `Escape` with focus in the page area (`dg press --css .pdf-scroll --key Escape`) also switches off `Sticky note`, `Pen` or `Eraser`. With focus on a toolbar button it does not. Switch the tool on again before the next stroke.
- A highlight's position is proven by geometry, not by the row alone. Compare the screenshot before and after `Zoom in`: the colour must still cover the same words.

# Import books

A reader adds a PDF or EPUB to the library. Dogear copies the file into its own library folder, shows a card for it, and never needs the original again. The card shows the book's real cover: the first page of a PDF, the cover image an EPUB declares, or a placeholder with the format and title when the EPUB has none.

## Sub-features

- `import-button` imports through the `Importar` button in the top bar.
- `import-empty` imports through `Importar un libro` in the empty library.
- `import-drop` imports a file dropped on the window.
- `import-copy` stores the bytes as `<data>/library/<bookId>/book.<ext>`, where `bookId` is their SHA-256.
- `import-duplicate` keeps one card and one stored file when the same bytes are imported again.
- `import-cover` shows the real cover after import and after relaunch, stores it once as `<data>/library/<bookId>/cover.jpg`, and keeps the placeholder for a book without one.

## How to get to it (user POV)

- Choose `Importar` in the library's top bar and pick files in the system dialog.
- Choose `Importar un libro` in the middle of an empty library.
- Drag files from the desktop into the window.

## Driving it with control-dogear

Preconditions:

- Baseline: an empty library. `dg snapshot --path import/00-empty.aria.yml` shows `0 libros` and the button `Importar un libro`.

- **Empty-state button.** Import the PDF from the empty state. Run `dg import tests/fixtures/walk.pdf --name "Importar un libro"`, then `dg wait --role button --name "Un paseo entre páginas"`. The card appears with `Dogear`, `0% leído` and `0 min de lectura · 0 notas`. Within a moment its cover shows the PDF's first page.
- **Top bar button.** Import the same file again. Run `dg import tests/fixtures/walk.pdf`. `dg get --text '/^\d+ libros?$/'` still reads `1 libro`.
- **Duplicate proof.** Run `dg db "SELECT count(*) AS n FROM books"`. The result is `1`.
- **File drop.** Drop the EPUB. Run `dg drop tests/fixtures/garden.epub`, then `dg wait --role button --name "El jardín de las palabras"`. A second card appears and the count reads `2 libros`. This EPUB declares no cover, so its card keeps the placeholder with `EPUB` and the title.
- **Stored copy.** Run `dg db "SELECT id, format, title, author, file_name, total_pages, cover FROM books ORDER BY title"`. There are two rows: `epub` with `total_pages` null and `cover` `none`, and `pdf` with `total_pages` 8 and `cover` `ready`. A `pending` cover is still rendering, so run it again. Then list `<data>/library/` (the `data` path is in `dg doctor`): each `id` is a folder holding `book.epub` or `book.pdf`, and the PDF's folder also holds `cover.jpg`.
- **Cover image.** Import the EPUB with a cover. Run `dg import tests/fixtures/cover.epub`, then `dg wait --role button --name "Un libro bajo el sol"`. Its cover shows a sun and an open book on green, and its row in `books` reads `ready`. Run `dg relaunch`: both real covers come back without rendering again and the garden EPUB keeps its placeholder.
- **Proof.** Run `dg screenshot --path import/01-library.png` and `dg errors`. The screenshot shows every card with its cover or placeholder, and the error list is empty.

## Gotchas

- `dg import` replaces the system dialog's answer, so the dialog's own file filter and multi-selection are never exercised. Say so in the report.
- The card is a button whose name holds all its text. Match it by title substring, as above, not with `--exact`.
- A failed import shows a toast starting `No se pudo importar el libro.` and adds no card. `dg wait` on the card then times out, so read `dg snapshot` for the toast.
- To prove the original is not needed, import a copy from the scratchpad, delete it, then open the book.
- A cover renders in the library after the card appears. Wait for `cover` to leave `pending` in `dg db` before a screenshot that should show it.
- `dg drop` drops at the centre of the window. In a reader the drop still imports, but the new card is only visible after `Biblioteca`.

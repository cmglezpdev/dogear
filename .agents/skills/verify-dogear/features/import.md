# Import books

A reader adds a PDF or EPUB to the library. Dogear copies the file into its own library folder, shows a card for it, and never needs the original again. The card shows the book's real cover: the first page of a PDF, the cover image an EPUB declares, or a placeholder with the title when the EPUB has none. A badge in the cover's top right corner reads `PDF` or `EPUB` on every card.

## Sub-features

- `import-button` imports through the `Import` button in the top bar.
- `import-empty` imports through `Import a book` in the empty library.
- `import-drop` imports a file dropped on the window.
- `import-copy` stores the bytes as `<data>/library/<bookId>/book.<ext>`, where `bookId` is their SHA-256. Editing the details later changes the stored file, never the id.
- `import-duplicate` keeps one card and one stored file when the same bytes are imported again.
- `import-details` takes the title, author and other details from the file, and the file name without its extension when it has no title.
- `import-cover` shows the real cover after import and after relaunch, stores it once as `<data>/library/<bookId>/cover.jpg`, and keeps the placeholder for a book without one.
- `import-format` shows one `PDF` or `EPUB` badge on every card, over the cover image or the placeholder, in a different colour for each format.
- `import-long-title` keeps the covers and progress bars of a row lined up whatever the titles' length. A title takes two lines at most and an author one, a title without spaces breaks inside the card, and hovering either shows its full text.

## How to get to it (user POV)

- Choose `Import` in the library's top bar and pick files in the system dialog.
- Choose `Import a book` in the middle of an empty library.
- Drag files from the desktop into the window.

## Driving it with control-dogear

Preconditions:

- Baseline: an empty library. `dg snapshot --path import/00-empty.aria.yml` shows `0 books` and the button `Import a book`.

- **Empty-state button.** Import the PDF from the empty state. Run `dg import tests/fixtures/walk.pdf --name "Import a book"`, then `dg wait --css '.book-card:has-text("Un paseo entre páginas")'`. The card appears with `Dogear`, `0% read` and `0 min reading · 0 notes`. Within a moment its cover shows the PDF's first page.
- **Top bar button.** Import the same file again. Run `dg import tests/fixtures/walk.pdf`. `dg get --text '/^\d+ books?$/'` still reads `1 book`.
- **Duplicate proof.** Run `dg db "SELECT count(*) AS n FROM books"`. The result is `1`.
- **File drop.** Drop the EPUB. Run `dg drop tests/fixtures/garden.epub`, then `dg wait --css '.book-card:has-text("El jardín de las palabras")'`. A second card appears and the count reads `2 books`. This EPUB declares no cover, so its card keeps the placeholder with the title.
- **Stored copy.** Run `dg db "SELECT id, format, title, author, language, file_name, total_pages, cover FROM books ORDER BY title"`. There are two rows: `epub` with `language` `es`, `total_pages` null and `cover` `none`, and `pdf` with `total_pages` 8 and `cover` `ready`. A `pending` cover is still rendering, so run it again. Then list `<data>/library/` (the `data` path is in `dg doctor`): each `id` is a folder holding `book.epub` or `book.pdf`, and the PDF's folder also holds `cover.jpg`.
- **Cover image.** Import the EPUB with a cover. Run `dg import tests/fixtures/cover.epub`, then `dg wait --css '.book-card:has-text("Un libro bajo el sol")'`. Its cover shows a sun and an open book on green, and its row in `books` reads `ready`. Run `dg relaunch`: both real covers come back without rendering again and the garden EPUB keeps its placeholder.
- **Format badge.** Look at the three cards in `dg screenshot --path import/01-formats.png`. The PDF's cover has one `PDF` badge and both EPUB covers have one `EPUB` badge in another colour, each in the top right corner and readable over the cover.
- **Long titles.** In the scratchpad, make one PDF with a title of 150 characters and one with a 60-character title without spaces (`pdf-lib`, `setTitle`). Import both with `dg import`, then run `dg screenshot --path import/02-long-titles.png`. In each row the covers share their top edge and the progress bars line up. Both long titles end in an ellipsis on their second line, inside the card. Run `dg hover --role heading --name "<long title>"` and take another screenshot after a second: a tooltip shows the full title.
- **Proof.** Run `dg screenshot --path import/03-library.png` and `dg errors`. The screenshot shows every card with its cover or placeholder and its format badge, and the error list is empty.

## Gotchas

- `dg import` replaces the system dialog's answer, so the dialog's own file filter and multi-selection are never exercised. Say so in the report.
- The card is a button whose name holds all its text, and its `Export` button holds the title too. Match the card with `.book-card:has-text(…)`, as above, not by role and name. The `Rename` pencil is another button, and its name has no title.
- A failed import shows a toast starting `Could not import the book.` and adds no card. `dg wait` on the card then times out, so read `dg snapshot` for the toast. A file that is not a PDF or EPUB, which only a drop can send, fails with `Choose a PDF or EPUB file.`
- A batch stops at its first failed file. The files before it are stored, but their cards appear only after the library reloads, for example after `Library`.
- To prove the original is not needed, import a copy from the scratchpad, delete it, then open the book.
- A cover renders in the library after the card appears. Wait for `cover` to leave `pending` in `dg db` before a screenshot that should show it.
- `dg drop` drops at the centre of the window. In a reader the drop still imports, but the new card is only visible after `Library`.

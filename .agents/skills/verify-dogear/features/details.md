# Book details

A reader corrects what Dogear knows about a book. A pencil on the library card changes the title in place. The `Details` tab of the reader's side panel holds everything: title, authors, description, publisher or site, published, language, source link and, for books, series, number and ISBN. A save goes to the database and into Dogear's copy of the file, and the open book keeps its place.

## Sub-features

- `details-rename` changes the title from the library card.
- `details-form` edits every detail in the reader's `Details` tab and names a wrong value next to its field.
- `details-draft` keeps unsaved text when the reader shows another tab, closes the panel or returns to the library.
- `details-file` writes the saved details into the stored copy. A PDF grows at its end and keeps every earlier byte.
- `details-locked` saves the details of a locked or certified PDF in Dogear only, and says so.
- `details-persist` shows the saved details after a relaunch, and when the original file is imported again.

## How to get to it (user POV)

- Point at a library card, or move to it with `Tab`, and choose the pencil (`Rename`).
- Choose `All details…` in that popover to open the book on the `Details` tab.
- In a reader, choose the pencil in the top bar (`Edit details`).
- In a reader, choose `Show panel`, then the `Details` tab.

## Driving it with control-dogear

Preconditions:

- `tests/fixtures/walk.pdf` and `tests/fixtures/garden.epub` are imported, in that order.
- Note the size of the stored PDF: `ls -l <data>/library/*/book.pdf`, with the `data` path from `dg doctor`.

- **Rename.** Run `dg hover --css '.book-card:has-text("Un paseo entre páginas")'`, then `dg click --css '.book-grid > :has-text("Un paseo entre") button[aria-label="Rename"]'`. A popover shows the title, selected. Run `dg fill --role textbox --name Title --value "A walk"`, `dg screenshot --path details/01-rename.png` and `dg press --key Enter`. `dg wait --css '.book-card:has-text("A walk")'` finds the card, still with the author `Dogear`.
- **Required title.** Open the popover again, fill the title with one space and press `Enter`. `dg wait --text "Enter a title."` passes and the popover stays. `dg press --key Escape` closes it and the card keeps `A walk`.
- **Open the form.** Open the book, go to page 5 as in [Read a PDF](./read-pdf.md), then run `dg click --role button --name "Edit details"`. The `Details` tab shows `Imported from walk.pdf`, and `Save` is disabled.
- **Draft.** Run `dg fill --role textbox --name "Publisher or site" --value "The Weekly Build"`, `dg click --role tab --name Contents`, `dg click --role tab --name Details`. `dg get --role textbox --name "Publisher or site"` still has the value. Close the panel with `Show panel`, choose `Edit details`, and it is still there.
- **Wrong value.** Run `dg fill --role textbox --name Published --value "2026-13"`, then `dg click --role button --name Save --exact`. The field shows `Use a year, YYYY-MM or YYYY-MM-DD.`, and `dg db "SELECT publisher FROM books WHERE format = 'pdf'"` is still null.
- **Save.** Fill `Published` with `2026-03` and choose `Save`. `Save` is disabled again, `dg get --css '[data-current-page="5"]'` still has `count` 1, and the pages go on turning. Run `dg db "SELECT title, author, publisher, published FROM books WHERE format = 'pdf'"`: it has the new values. Run `dg screenshot --path details/02-saved.png`.
- **Stored copy.** `<data>/library/<bookId>/book.pdf` is a few kilobytes larger, and its folder holds no other new file. `cmp <data>/library/<bookId>/book.pdf tests/fixtures/walk.pdf` reports only the end of the fixture (`EOF on tests/fixtures/walk.pdf`), so every original byte is in place.
- **EPUB.** Open the EPUB, choose `Edit details`, read `dg get --css .epub-content --attr data-cfi`, change the title and save. The CFI is the same, and `Next` still turns the page.
- **Locked PDF.** Import a PDF that has an owner password and change its title. A message says `The details are saved in Dogear, but the file itself was not updated.` and `This PDF is locked against changes.` The card has the new title and the stored file keeps its bytes.
- **Relaunch and import again.** Run `dg relaunch`: the cards show the edited titles. Run `dg import tests/fixtures/walk.pdf`: there is no new card, and the title stays edited.
- **Proof.** Run `dg errors`. The list is empty.

## Gotchas

- `Rename` is the accessible name of every card's pencil, so scope it to one card with `--css` as above. Its description is the title.
- The pencil is transparent until the pointer is over the card or it has the focus. `dg click` finds it either way.
- `Save` also names a button in the notes popover. Use `--exact`, and close that popover first.
- Series, number and ISBN are behind `Book details`, which starts open only when one of them has a value.
- The repository has no locked PDF. Make one outside it, for example with `pikepdf` and `Encryption(owner='x', user='')`.
- A book imported before database schema version 7 gets its details in the background after the first launch. The cards show them once every such book has been read, with no need to leave the library.

# Export a book

A reader saves a copy of a library book that carries their highlights, comments, sticky notes and ink. They pick which of these go in. The copy also has the details they edited, because Dogear writes those into its own file first. A PDF gets standard annotations that other PDF apps can edit. An EPUB gets coloured text, and numbered links to a `Notes` chapter at the end. The book in the library stays as it was.

## Sub-features

- `export-open` opens the `Export book` dialog from the button on a card's cover.
- `export-choices` picks `Highlights`, `Notes and comments`, `Drawings` (PDF only) and the mark colours. A row with no marks is disabled, and a book with no marks shows no colours.
- `export-pdf` writes the marks as PDF annotations, beside those the file already had.
- `export-epub` writes highlights as coloured text and comments as `[1]` links to the `Notes` chapter.
- `export-comment-alone` keeps a comment as a note at the same place when its highlight or drawing is left out.
- `export-copy` writes the same bytes as the stored book when nothing would change.
- `export-cancel` keeps the dialog and its choices when the system dialog is canceled.

## How to get to it (user POV)

- Move the pointer over a card in the library. The `Export` button appears on the top left of the cover.
- Press Tab on a focused card. The button takes the focus and appears.

## Driving it with control-dogear

Preconditions:

- `walk.pdf` and `garden.epub` are imported, and the library is open.
- `out` is an existing folder in the scratchpad, outside `<data>`. `dg export` resolves a relative path against the repository root, so give an absolute path in quotes, such as `"$out/walk.pdf"`.

- **A copy.** Export a book with no changes. Run `dg hover --css '.book-card:has-text("Un paseo entre páginas")'`, `dg click --role button --name "Export Un paseo entre páginas" --exact`, then `dg wait --role dialog --name "Export book"`. `Highlights`, `Notes and comments` and `Drawings` read `0` and are disabled, and there are no colour circles. Run `dg export "$out/copy.pdf"`, then `dg wait --text "Exported copy.pdf."`. `cmp tests/fixtures/walk.pdf "$out/copy.pdf"` prints nothing.
- **Make marks.** Make a yellow highlight with a comment, a sticky note and one ink stroke on page 1 of the PDF, as in [Notes and marks](./marks.md), then return with `dg click --role button --name Library`.
- **Choices.** Open the dialog again. Run `dg get --role dialog --name "Export book"`: the counts are `1` highlight, `2` notes and comments and `1` drawing. Capture `dg screenshot --path export/01-dialog.png`.
- **PDF.** Run `dg export "$out/walk.pdf"`, then `dg wait --text "Exported walk.pdf."` and `dg wait --role dialog --name "Export book" --state hidden`. Render it with `qlmanage -t -s 1200 -o "$out" "$out/walk.pdf"`: the highlight covers the same words and the stroke is where the app shows it. Quick Look draws no sticky notes, so open the file in Preview to see the note.
- **Comment alone.** Open the dialog, run `dg click --role checkbox --name Highlights`, then `dg export "$out/notes.pdf"`. The new file has no highlight. Preview shows a note with the comment at the start of the words.
- **Colours.** Open the dialog. The circles are toggle buttons, all pressed, in the toolbar `Colors to export`. Run `dg click --in '[aria-label="Colors to export"]' --role button --name Yellow --exact`: its `aria-pressed` turns `false`. Run `dg export "$out/no-yellow.pdf"`. Every mark of that colour is left out, sticky notes included.
- **Cancel.** Open the dialog, untick `Highlights`, then run `dg export --cancel`. No toast appears, the dialog stays open and `Highlights` is still unticked. Close it with `dg press --key Escape`.
- **EPUB.** Highlight `El umbral` in the EPUB with a comment, return to the library, open `Export El jardín de las palabras` and run `dg export "$out/garden.epub"`, then `dg wait --text "Exported garden.epub."`. Then run `dg import "$out/garden.epub"`. The new card says `0 notes`, because the marks are now part of its text. Open it with `dg click --css '.book-card:has-text("0 notes"):has-text("El jardín de las palabras")'`: the heading has a yellow background and ends in `[1]`.
- **Notes chapter.** Run `dg click --frame epub --role link --name "[1]"`, then `dg wait --frame epub --role heading --name Notes`. The entry holds the quote and the comment. `dg click --frame epub --role link --name "[1]"` goes back to the heading. An EPUB sticky note gets a number too, and its entry reads `Sticky note` instead of a quote. A highlight without a comment gets only its colour.
- **Stored copy.** Run `shasum -a 256 <data>/library/*/book.*` (the `data` path is in `dg doctor`). Every hash equals the name of its folder, unless you edited the details of that book.
- **Edited details.** Rename the PDF to `A walk` as in [Book details](./details.md), then open `Export A walk` and run `dg export "$out/renamed.pdf"`. `mdls -name kMDItemTitle "$out/renamed.pdf"` gives `A walk`.
- **Proof.** Run `dg screenshot --path export/02-epub.png` with the exported EPUB open, then `dg errors`. The error list is empty.

## Gotchas

- `dg export` clicks `Export…` in the dialog that is already open. Open it first, or the step times out.
- `dg export` replaces the answer of the system dialog, so the suggested file name and the question before replacing a file are never exercised. Say so in the report.
- An export into the library folder fails with `Choose a folder outside the Dogear library.`, so never use a path under `<data>`.
- A mark whose passage is not found is never drawn somewhere else. An EPUB lists it in `Notes` without a link back, and the toast says how many there are.
- Comments export as plain text. Bold, links and lists lose their formatting, not their words.
- A locked PDF exports only as an exact copy, with the details it came with. With marks to write, a toast starting `Could not export the book.` says that the PDF is locked, and the dialog stays open.

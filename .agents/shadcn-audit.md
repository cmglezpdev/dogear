# shadcn-audit notes

Dogear's notes for the global `shadcn-audit` skill (github.com/cmglezpdev/fleet). Paths below are under `src/renderer/src/`.

## UI folder

The files in `components/ui` stay as the shadcn CLI writes them, and `AGENTS.md` allows a hand edit only to fix a real bug. When applying, ask the user before you add a variant or change a component's base.

## Lint

`pnpm lint` runs ESLint (`no-restricted-syntax` on renderer `.tsx` files) and `scripts/check-css-tokens.mjs`. It already checks these, so reviewers do not report them:

- The rule-based part of `hand-made-widget`: native controls, widget roles, `aria-pressed`, `aria-selected` and `aria-checked`, and `title` hints.
- Part of `broken-composition`: a `gap-*` class on a `ToggleGroup` without `spacing`, or on a `ButtonGroup`.
- The `fixed-colour` cases written as hex or `rgb()` in `className`, and as hex or a function such as `rgb()` or `oklch()` in renderer CSS outside the `:root` and `[data-color...]` token blocks.

Reviewers still report `variant-rebuild`, `control-css`, `theme-bypass`, `fixed-colour` for Tailwind palette classes (`bg-red-500`), colour names (`text-white`) and `style` colours, and the `hand-made-widget` and `broken-composition` cases lint cannot see.

## Own drawing

The reader's drawing: the PDF.js pages and text layer, highlight boxes, sticky-note markers on a page, the SVG ink overlay, Foliate's EPUB view, heatmap cells, book covers and other data drawing, and the CSS for all of these.

## Accepted

Radius, shadow and descendant size classes on a component that is already the right one (`bg-card`, `rounded-full`, `shadow-md`, `[&_button]:size-7`) keep the design, like the size and colour classes.

- `timer/ReadingTimer.tsx`: the idle timer chip is an outline Button with `bg-card`, `rounded-full`, `shadow-md`, its own height and the opacity classes. It floats over the page, so it takes the card colour.
- `timer/ReadingTimer.tsx`: the running pill sizes its icon Buttons with `[&_button]:size-7 [&_button]:rounded-full`, and the finished card sizes its two Buttons with `[&_button]:h-[34px]`. Both keep the pill and card at 34 px.
- `timer/ReadingTimer.tsx`: the finished "Time's up" Card lays out its own title, text and actions with its own padding.
- `stats/StatsView.tsx`: StatCard is a Card with its own label, value and padding.
- `stats/Heatmap.tsx`: the cell TooltipContent looks like a small card (border, `bg-card`, no arrow) and is hidden while closed.
- `App.tsx`: the book tile is a ghost Button with its own look turned off, around the cover and the book details.
- `App.tsx`: the empty library uses Empty with its own spacing and without EmptyHeader or EmptyContent.
- `readers/NotesPanel.tsx`: the note jump is a ghost Button that underlines only its quote on hover, and the note actions are sized with `[&_button]:h-7`.
- `readers/PdfReader.tsx`: the page field is a Label around an Input with a separate page count, without InputGroup.
- `style.css`: `.mark-tools button { padding: 8px }` below 1100 px makes the PDF tools square once their labels hide.
- Size classes on ToggleGroupItems (`h-auto`, `py-[7px]`, `text-[11px]`) in the timer and the heatmap.
- `readers/RichText.tsx`: the toolbar Toggles style the pressed state from `aria-pressed`, because the TooltipTrigger around each one overrides its `data-state`.

## Screenshots

Take them with the `verify-dogear` skill.

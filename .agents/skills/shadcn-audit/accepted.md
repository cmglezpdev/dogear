# Accepted design choices

The audit reports none of these. Add a line when the user keeps a finding as it is: the file, what stays, and why.

- `timer/ReadingTimer.tsx`: the idle timer chip is an outline Button with `bg-card`, `rounded-full`, `shadow-md`, its own height and the opacity classes. It floats over the page, so it takes the card colour.
- `timer/ReadingTimer.tsx`: the running pill sizes its icon Buttons with `[&_button]:size-7 [&_button]:rounded-full`, and the finished card sizes its two Buttons with `[&_button]:h-[34px]`. Both keep the pill and card at 34 px.
- `timer/ReadingTimer.tsx`: the finished "Tiempo cumplido" Card lays out its own title, text and actions with its own padding.
- `stats/StatsView.tsx`: StatCard is a Card with its own label, value and padding.
- `stats/Heatmap.tsx`: the cell TooltipContent looks like a small card (border, `bg-card`, no arrow) and is hidden while closed.
- `App.tsx`: the book tile is a ghost Button with its own look turned off, around the cover and the book details.
- `App.tsx`: the empty library uses Empty with its own spacing and without EmptyHeader or EmptyContent.
- `readers/NotesPanel.tsx`: the note jump is a ghost Button that underlines only its quote on hover, and the note actions are sized with `[&_button]:h-7`.
- `readers/PdfReader.tsx`: the page field is a Label around an Input with a separate page count, without InputGroup.
- `style.css`: `.mark-tools button { padding: 8px }` below 1100 px makes the PDF tools square once their labels hide.
- Size classes on ToggleGroupItems (`h-auto`, `py-[7px]`, `text-[11px]`) in the timer and the heatmap.
- `readers/RichText.tsx`: the toolbar Toggles style the pressed state from `aria-pressed`, because the TooltipTrigger around each one overrides its `data-state`.

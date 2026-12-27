# Settings

A page that opens from the library. It shows the four timer shortcuts and lets the reader record a new one for each. Discard has none until the reader sets one. The [`Translation`](./translate.md), [`Updates`](./updates.md) and [`About`](./about.md) sections below them have their own recipes. A change saves at once and works the next time a book is open.

## Sub-features

- `settings-open` opens the page from the library and goes back.
- `settings-record` records a new shortcut for `Start`, `Pause`, `Complete` or `Discard`.
- `settings-remove` removes the Discard shortcut, the only one that can be unset.
- `settings-cancel` leaves the shortcut as it was on Escape or when the button loses the focus.
- `settings-refuse` refuses an unsupported, reserved or taken key, with the reason, and keeps recording.
- `settings-share` lets `Start` and `Pause` share one key, which then toggles the timer.
- `settings-reset` puts the default shortcuts back.

## How to get to it (user POV)

- In the library, choose the gear icon (`Settings`) in the top bar, between `Import` and `Appearance`. The gear is not offered inside a reader.
- In a reader, a failed translation offers `Open Settings`. See [Translation](./translate.md).
- Choose the button that shows a shortcut, then press the new keys.
- Choose `Library` to go back.

## Driving it with control-dogear

The recipe quotes the shortcuts as macOS shows them. Windows and Linux show `Alt+S` for `⌥S` and `Ctrl+Shift+G` for `⌃⇧G`.

Preconditions:

- `walk.pdf` is imported and the library is visible.
- No settings are stored: `dg db "SELECT count(*) AS n FROM settings"` is `0`.

- **Open.** Run `dg click --role button --name Settings --exact`, `dg wait --role heading --name Settings`, then `dg snapshot --path settings/00-defaults.aria.yml`. The four buttons are `Change shortcut for Start, ⌥S`, `Change shortcut for Pause, ⌥P`, `Change shortcut for Complete, ⌥C` and `Change shortcut for Discard, not set`, and `Reset to defaults` is disabled. The heading and every section share one column, centered in the window at any width.
- **Cancel.** Run `dg click --role button --name "Change shortcut for Start"`, `dg wait --text "Press keys…"`, then `dg press --key Escape`. The button shows `⌥S` again and the settings table is still empty.
- **Refuse.** Run `dg click --role button --name "Change shortcut for Complete"`. After `dg press --key Meta+w`, `dg get --role alert` reads `Dogear or the system already uses this shortcut.` On Windows and Linux, `dg press --key Alt+F4` gives the same reason. After `dg press --key Alt+s` it reads `Start and Complete cannot share a shortcut.` After `dg press --key ArrowUp` it reads `Use a letter, a digit or a function key.` The button still shows `Press keys…` and the table is still empty. Run `dg press --key Escape`.
- **Change.** Run `dg click --role button --name "Change shortcut for Start"`, `dg press --key Control+Shift+g`, then `dg wait --role button --name "Change shortcut for Start, ⌃⇧G"`. `dg db "SELECT value FROM settings"` has `"start":"Ctrl+Shift+G"`. Run `dg screenshot --path settings/01-changed.png`.
- **It persists and works.** Run `dg relaunch`, open the book, and run `dg press --key Alt+s`: `dg get --css .reading-timer --attr data-status` reads `idle`. Run `dg press --key Control+Shift+g` and it reads `running`. Go back with `dg click --role button --name Library`.
- **Share one key.** On the page, run `dg click --role button --name "Change shortcut for Pause"` and `dg press --key Control+Shift+g`. In the book, pressing `Control+Shift+g` three times gives `running`, `paused` and `running`.
- **Set and remove Discard.** On the page, run `dg click --role button --name "Change shortcut for Discard"` and `dg press --key Alt+x`. The button shows `⌥X`, and `Alt+x` in the book discards a running or paused timer. Back on the page, run `dg click --role button --name "Remove shortcut for Discard"`. The button shows `Not set`, and the stored record has `"discard":null`.
- **Reset.** On the page, run `dg click --role button --name "Reset to defaults"`. The buttons show `⌥S`, `⌥P`, `⌥C` and `Not set`, and the button is disabled. Run `dg errors`.

## Gotchas

- `Settings` needs `--exact`.
- The settings row exists only after the first save of any setting. `Appearance` writes the same row.
- The recording button is named `Press keys for <action>`. Any click elsewhere cancels the recording.
- `dg press` sends keys to the page only. It cannot show that macOS or the app menu leaves a combination such as Command+W alone while the page records.

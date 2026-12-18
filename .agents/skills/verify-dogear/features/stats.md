# Statistics

Dogear counts a page as read once it has been the current page for about 3 seconds, and saves timed sessions. The `Statistics` screen turns those facts into streaks, totals for today, the last 7 days and all time, a heatmap of the last 53 weeks, and a table of books.

## Sub-features

- `stats-visit` records one page visit per book, day and page after about 3 s on the page.
- `stats-skip` records nothing for pages passed in a jump.
- `stats-streak` shows `Current streak` and `Longest streak`.
- `stats-totals` shows `Today`, `Last 7 days` and `All time` as pages and time.
- `stats-heatmap` fills one cell per day read, by `Pages` or `Minutes`, with a tooltip per day.
- `stats-books` lists each book with its type (`PDF` or `EPUB`), progress, pages read, time and last read date.

## How to get to it (user POV)

- Read: open a book and stay on a page. No button is involved.
- Choose `Statistics` in the library's top bar.

## Driving it with control-dogear

Preconditions:

- A fixed clock: `dg launch --now 2026-03-10T09:00:00`.
- `walk.pdf` is imported. `dg db "SELECT count(*) AS n FROM page_visits"` is `0`.

- **Read on day 1.** Run `dg click --css '.book-card:has-text("Un paseo entre páginas")'`, `dg wait --css '[data-current-page="1"]'`, then poll: `until dg db "SELECT count(*) AS n FROM page_visits WHERE day = '2026-03-10'" | grep -q '"n": 1'; do sleep 1; done`. One row is `2026-03-10`, page `1`.
- **A jump counts nothing.** Run `dg fill --role spinbutton --name "Go to page" --value 8`, `dg press --role spinbutton --name "Go to page" --key Enter`, `dg wait --css '[data-current-page="8"]'`, and at once `dg click --role button --name Library`. `dg db "SELECT page FROM page_visits ORDER BY page"` still lists only page `1`.
- **Days 2 and 3.** For each of `2026-03-11T09:00:00` and `2026-03-12T09:00:00`: run `dg relaunch --now <that time>`, open the book, go to page 1 as in [Read a PDF](./read-pdf.md), poll for that day's row as above, then `dg click --role button --name Library`. The book reopens on page 8, so go to page 1 at once: after 3 s there, page 8 counts too.
- **Open statistics.** Run `dg click --role button --name "Statistics"`, `dg wait --role heading --name "Statistics"`, then `dg snapshot --path stats/00-stats.aria.yml`.
- **Streaks.** `dg get --role group --name "Current streak" --exact` has the label and then `3 days`, and `Longest streak` the same.
- **Totals.** `dg get --role group --name Today --exact` reads `1 page · 0 min`. `Last 7 days` and `All time` read `3 pages · 0 min`.
- **Heatmap.** `dg get --css '.heat-grid .heat-cell:not([data-level="0"])'` has `count` 3, and `dg get --css '.heat-grid .heat-cell'` has `count` 371.
- **Tooltip.** Run `dg hover --css '.heat-grid .heat-cell[data-day="2026-03-10"]'`, `dg wait --role tooltip`, then `dg get --role tooltip`. It reads `March 10, 2026: 1 page, 0 min`.
- **Minutes.** Run `dg click --role radio --name Minutes`. With no timed session the filled count is `0`. Run `dg click --role radio --name "Pages"` and it is 3 again.
- **Books table.** `dg get --role row --name "Un paseo entre páginas"` reads `PDF`, `0%` (the book was left on page 1), `3` pages, `0 min` and `Mar 12, 2026`.
- **Proof.** Run `dg screenshot --path stats/01-stats.png`, `dg db "SELECT day, page FROM page_visits ORDER BY day"` and `dg errors`.
- **Broken streak.** In a new session, read on `2026-03-10` only, then `dg relaunch --now 2026-03-12T09:00:00` and open statistics. `Current streak` reads `0 days` and `Longest streak` reads `1 day`. After the three days above, `dg relaunch --now 2026-03-14T09:00:00` gives `0 days` and `3 days`.

## Gotchas

- The 3 seconds are real time. Poll `page_visits`, and leave a page sooner than that when it must not count.
- A reopened book starts on its saved page, so the page visited on a later day is the saved one. The key is (book, day, page): the same page on a new day is a new row, and twice on one day is one row.
- `--now` sets where main's clock starts, and time runs on from there. Only a relaunch changes the day.
- The current streak is alive when the last day read is today or yesterday. Two days back, it is `0 days`.
- Time in the totals comes from [timer](./timer.md) sessions. Add a stopwatch session on one day and that day's tooltip, the totals, the `Minutes` view and the book's `Time` and `Last read` change. A saved session also makes its day count toward the streak, with no page read.
- The tooltip appears after a short delay. Use `dg wait --role tooltip` before `dg get`.
- An EPUB's pages are approximate locations, and its row in the books table shows `≈` before the count.
- The grid has 371 `.heat-cell` elements. Days later in the current week are drawn without a name or tooltip, so `dg snapshot` lists fewer. Query the grid with `dg get` to keep the output short.

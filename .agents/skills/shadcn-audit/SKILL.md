---
name: shadcn-audit
description: "Audit changed renderer files for hand-made UI that a shadcn/ui component should replace, and list each finding with the component to use. Run only when the user asks, with /shadcn-audit (Claude Code) or $shadcn-audit (Codex). Optional argument: `all` for the whole renderer, or file paths."
disable-model-invocation: true
context: fork
---

# shadcn audit

`pnpm lint` already rejects raw controls (`<button>`, `<input>`, `<select>`, `<table>`, ...), hand-made ARIA widgets and `title` hints. This audit covers what a lint rule cannot see: components rebuilt from `div`s, spans, state and CSS. The aim is that the renderer uses a shadcn/ui component wherever one exists, so there is one way to build each control.

Report the findings. Do not edit files.

## 1. Scope

With no argument, audit the renderer files this branch changes against `main`, including uncommitted and untracked files:

```sh
base=$(git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main)
{ git diff --name-only --diff-filter=d "$base"; git ls-files --others --exclude-standard; } \
  | sort -u | grep -E '^src/renderer/src/.*\.(tsx|css)$' | grep -v '^src/renderer/src/components/ui/'
```

With `all`, audit every file from `git ls-files 'src/renderer/src/*.tsx' 'src/renderer/src/*.css'`, still excluding `components/ui/`. With paths, audit those files.

If the list is empty, say so and stop. In the default scope, read `git diff "$base" -- <file>` to find the new code, and read the whole file for context. Report problems in unchanged code of a changed file under a separate "Already there" heading.

## 2. Hard rule first

Run `pnpm lint`. List every `no-restricted-syntax` error in scope first: the branch cannot merge with them.

## 3. Catalogue

- All components: `curl -s https://ui.shadcn.com/llms.txt | grep '/docs/components/'`. Each line gives a component's name, its docs URL and one sentence on what it is. Audit against this list.
- Installed: `ls src/renderer/src/components/ui`. Prefer these.
- The last part of the docs URL is the name for `pnpm dlx shadcn@latest add <name>`. A few entries, such as Date Picker and Data Table, are recipes built from other components and have no `add` command; their docs say what to install.
- When the one-line description is not enough to decide, read the component's docs as Markdown: its URL plus `.md`, for example `https://ui.shadcn.com/docs/components/card.md`. Read only the components you are about to suggest.

## 4. What to look for

Read each file. For each piece of markup with its own state, styling or behaviour, ask whether a component in the catalogue already does that job. Common cases are a bordered box with a heading (Card), a button that opens a list of actions (Dropdown Menu), state that shows or hides a section (Collapsible), and an `overflow-auto` panel (Scroll Area).

Also flag:

- A shadcn component restyled by `className` to recreate another variant or component, for example a `Button` given its own background and border instead of `variant="outline"`.
- Rules in `style.css` that style controls. That file holds only layout and reader styles; control styling comes from the components.
- Colours written as hex or `rgb()` outside the tokens in `style.css` `:root`. Use the token utilities (`bg-card`, `text-muted-foreground`, ...).
- A local component that duplicates one in `components/ui` or wraps it without adding behaviour.

These are not findings: layout `div`s (flex and grid wrappers, page sections), the PDF.js pages and text layer, the SVG ink overlay, Foliate's EPUB view, heatmap cells and other data drawing, and markup that already uses the right component.

## 5. Report

Group findings by file:

```
src/renderer/src/Example.tsx
- :42 (sure) Hand-made dropdown: a Button toggles an absolutely positioned list of actions. Use DropdownMenu. Not installed: `pnpm dlx shadcn@latest add dropdown-menu`. Move the actions into DropdownMenuItem and drop `menuOpen` state.
```

Each finding has the line, `sure` or `likely`, what was built by hand, the component, whether it is installed or the `add` command, and one sentence on how to migrate. End with the counts: lint errors, sure findings, likely findings, files clean. If a file is clean, list it as clean.

Finish with: "Reply `apply` to migrate the sure findings." Applying is a separate request, made in the main chat.

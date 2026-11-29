---
name: shadcn-audit
description: "Audit changed renderer files for hand-made UI that a shadcn/ui component should replace. Two Sonnet reviewers read each block of files independently, and only what both find, or what the orchestrator verifies, is reported. Run only when the user asks, with /shadcn-audit (Claude Code) or $shadcn-audit (Codex). Optional argument: `all` for the whole renderer, or file paths."
disable-model-invocation: true
---

# shadcn audit

The aim is that the renderer uses a shadcn/ui component wherever one exists, so there is one way to build each control. The report must hold no false positives: every finding in it is either reported by two independent reviewers or checked by you against its evidence.

`pnpm lint` already covers everything a rule can decide: raw controls, hand-made ARIA widgets, `title` hints, `gap-*` on a `ToggleGroup` without `spacing` or on a `ButtonGroup`, colour literals in `className`, and colours in renderer CSS outside `:root`. The reviewers look only for what lint cannot see.

You orchestrate. Do not read the audited files yourself, except the lines a single reviewer cites (step 5). Do not edit files.

## 1. Scope

With no argument, audit the renderer files this branch changes against `main`, including uncommitted and untracked files:

```sh
base=$(git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main)
{ git diff --name-only --diff-filter=d "$base"; git ls-files --others --exclude-standard; } \
  | sort -u | grep -E '^src/renderer/src/.*\.(tsx|css)$' | grep -v '^src/renderer/src/components/ui/'
```

With `all`, audit every file from `git ls-files 'src/renderer/src/*.tsx' 'src/renderer/src/*.css'`, still excluding `components/ui/`. With paths, audit those files. If the list is empty, say so and stop.

## 2. Lint

Run `pnpm lint`. List every error in scope first: the branch cannot merge with them. Reviewers do not report what lint reports.

## 3. Blocks

Count the lines of each file in scope (`wc -l`). Reviewers read whole files, so size the blocks by file length:

- Total of 1000 lines or less: one block with every file.
- More: sort the files by path, so files in the same folder stay together, and fill blocks of at most 1000 lines in that order. Never split a file. A file longer than 1000 lines is a block of its own.

## 4. Two reviewers per block

For every block, start two reviewers with the same prompt. Neither knows about the other. Start every reviewer of every block at once, in one message, and wait for all of them.

The prompt is: "Read `.agents/skills/shadcn-audit/reviewer.md` and follow it." Then add the base commit (`$base`, or `none` for `all` and for paths) and the block's file list, one path per line.

Model: Claude Sonnet at high effort.

- Claude Code: the `Agent` tool with `subagent_type: "general-purpose"`, `model: "sonnet"`, `effort: "high"`, `run_in_background: false`.
- Codex: T3 `delegate_task` with `target.providerInstanceId` `claudeAgent`, `target.model` `claude-sonnet-5-5`, `target.options.effort` `high`. Start them all, then follow the `next` value T3 returns.
- If neither tool is available, run the reviewers on the session model and say so in one line of the report.

## 5. Consensus

Each reviewer returns finding lines (format in `reviewer.md`). Two findings from the two reviewers of a block match when they name the same file and their line ranges overlap or lie within 3 lines of each other.

- Both reviewers report it: confirmed. If they suggest different fixes, read the cited lines and keep the fix whose evidence holds.
- One reviewer reports it: check it yourself. Read the cited lines of the audited file and the cited lines of `components/ui`, and apply the rules in `reviewer.md`, including its list of what is not a finding and `accepted.md`. Keep it only if the evidence holds exactly as written. Otherwise drop it.
- Neither reports it: it does not exist. Do not look for more.

## 6. Report

Write in the user's language. Group by file:

```
src/renderer/src/Example.tsx
- :42 [broken-composition] A gap on the ToggleGroup leaves its items with square corners. Evidence: toggle-group.tsx:71 `data-[spacing=0]:rounded-none`. Fix: set spacing={1} and drop gap-1.
```

Order: lint errors, findings confirmed by both reviewers, then findings that one reviewer reported and you verified (mark these `(verified)`). Then the counts: lint errors, confirmed findings, single-reviewer findings kept and dropped, files clean. List clean files.

Finish with: "Reply `apply` to migrate these findings, or name the ones to leave as they are." When the user keeps a finding as a design choice, add it to `accepted.md` in the same change, so no later audit reports it again.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues for `hesam1993/grocery_inventory`. See `docs/agents/issue-tracker.md`.

### Required implementation workflow

1. Before making changes, fetch `origin/develop` and create a separate branch from it for each implementation. Never commit implementation work directly to `develop` or `main`.
2. Verify the changes, commit them on the implementation branch, and push that branch to `origin`.
3. Open a pull request from the implementation branch into `develop` with `gh pr create --base develop`. Include a summary, verification results, and a link to the corresponding issue when one exists.
4. Verify that the PR is open and targets `develop`. Include its URL in the completion report. If pushing or opening the PR fails, report the blocker and the branch name. The implementation is incomplete until the PR is open.

### Required issue updates

After every implementation, update the corresponding GitHub issue before reporting completion.

- Comment with what changed, the PR link, verification results, and any remaining gaps. State whether the PR is open or merged.
- Check off only verified acceptance criteria. Close the issue as completed when all requirements are met. Otherwise leave it open and identify what remains.
- For a child issue, link the resolution under `## Decisions so far` on its parent map.
- Read the issue back to verify the comment, checklist, and state. A PR targeting `develop` will not automatically close an issue via `Closes #N`. If GitHub access fails, report the outstanding update explicitly.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

This project uses a single-context layout. See `docs/agents/domain.md`.

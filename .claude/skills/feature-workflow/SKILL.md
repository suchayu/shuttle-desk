---
name: feature-workflow
description: The end-to-end process for building any new feature, fix, or
  change in this project, from planning through tests to a finished commit.
  Use this whenever the user asks to build, add, implement, fix, or change
  functionality, even for small changes, and even if they don't mention
  planning or tests.
---

# Feature workflow

## 1. Plan before coding
Write a short plan in the chat: what files change, what new files appear,
and how it will be tested. Wait for the user to approve it. This catches
misunderstandings before they turn into large diffs.

## 2. Branch (every change, no exceptions except live-data)
Create a branch from an up-to-date `main` named `feat/<short-name>`,
`fix/<short-name>`, `docs/<short-name>` or `chore/<short-name>`, before
the first edit. This applies to every change: code, docs, CLAUDE.md, skills,
scripts, workflows, even a one-line fix.

- **Never commit directly to `main`.** `main` is what runs on tournament day
  and what the public website is built from: a push to `main` rebuilds the
  website on GitHub Pages.
- **Merge into `main` only when the user explicitly says so** for that branch
  (approval for one branch does not cover the next). Before merging, the full
  test suite and linter must pass on the branch. Then merge, push `main`, and
  delete the branch.
- Pushing the branch itself to GitHub is fine (it starts no website build);
  ask before the first push of a branch.
- During a **code freeze** (e.g. the days around a tournament) the work still
  goes on a branch but is not merged until the user lifts the freeze.

**The only exception is the `live-data` branch** (published results):
- The laptop's backend commits and force-pushes results there by itself
  (`PublishService`); that is not a code change and needs no branch.
- Keeping the copy of `.github/workflows/pages.yml` on `live-data` in step
  with `main` (docs/DEPLOY.md) is done on `live-data` directly, after the
  workflow change itself has been merged to `main` through a branch.
- Never commit code, docs or anything other than `data/` and that workflow
  copy to `live-data`.

## 3. Build in small steps
Make one logical change at a time. After each one, run the relevant tests.
Small steps make failures easy to trace.

## 4. Test
Every feature gets at least one test for the expected behavior and one for
a failure or edge case. If a skill exists for the type of code involved
(an endpoint, a component), follow its testing section.

## 5. Finish
Run the full test suite and the linter. Then summarize what changed and
propose a commit message in this format:

    feat(scope): what changed in the imperative mood

Example: `feat(auth): add password reset via email`

Commit on the branch, then ask the user whether to merge it into `main`
(see step 2). Do not merge on your own.
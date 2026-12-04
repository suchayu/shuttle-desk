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

## 2. Branch
Create a branch named `feat/<short-name>` or `fix/<short-name>`.
Keeping work off `main` makes it easy to throw away a bad attempt.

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
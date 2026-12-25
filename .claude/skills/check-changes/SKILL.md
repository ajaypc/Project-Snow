---
name: check-changes
description: Check a TouseOS change before committing it - types, lint, unit tests, database tests, and proof that the fix works in the running app. Use before every commit or pull request, when someone asks to test, verify or "make sure it works", after a dependency update, and when a test fails or seems flaky.
---

# Check a change

## Run the checks

```bash
.claude/skills/check-changes/scripts/check.sh
```

It runs types, lint and all unit tests at the same time and shows each result. Commit only when all three pass. If anything under `supabase/` changed, also run `.claude/skills/change-database/scripts/db-test.sh`.

For one file: `npx vitest run tests/unit/<name>`. The event tests that need `AGENT08_LOCAL_*` settings are skipped without them; that is expected.

`npm run build` is slower and shares `.next` with the running app. The automated checks on GitHub run it, so run it yourself when routes, imports or packages changed.

## Browser tests

`npm run test:e2e` opens every page as each test login, against the copy running on port 3000. Run it after changing a page, a menu item, a button or a permission. For one person: `npm run test:e2e -- every-page -g "chapter treasurer"`. Details and the button list: `tests/browser/README.md`.

`node scripts/workflow-gifs/run-jobs.mjs --check` does each role's real jobs from start to finish, such as charging dues or changing someone's role. Run it after changing how something is saved. Add words from the folder names in `workflows/` to run only some: `--check treasurer`.

## Prove the fix

Passing tests show that nothing known broke. They don't show that the problem is fixed.

1. Reproduce the problem first, and write down the wrong result.
2. Add a test that fails without the fix. Confirm it by running it on the old code.
3. See it working in the app (run-locally skill), as the person affected and as someone who should be refused. Compare what the app shows with what the database holds.
4. Remove your test data.

If a check couldn't be run, say so in the summary.

## Writing unit tests

- Copy the setup of a recent test such as `tests/unit/money-lists.test.ts`.
- `tests/unit/02-fake-db.ts` is an in-memory database. It applies filters, returns at most 1,000 rows, refuses very long id lists, and can fail on demand with `db.failOn.add("payments.select")`. It knows nothing about access rules, triggers or filters on joined tables; those need a database test.
- Test that a failed read gives an error and not a zero or an empty list.

## Commit

One finished fix per commit, on its own branch. Say in plain words what was wrong, what changed, and which migration must run first. Pushing, opening a pull request and merging are for the person to ask for.

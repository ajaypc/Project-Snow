---
name: change-database
description: Write and test a TouseOS database change - tables, columns, access rules (RLS policies), triggers, functions, role permissions. Use for anything under supabase/migrations or supabase/tests, whenever a fix needs the database to enforce something, when someone asks who can read or change a table, or when a query returns nothing or "permission denied" for one role.
---

# Change the database

Members can call the database directly from a browser, without going through the app's routes. A check that exists only in a route can be skipped, so the rule itself belongs in the database.

## Write the migration

- Add a file; never edit one that has been merged. Name it `NNN_what_it_does.sql` with the next free number. Check other branches too, because numbers have clashed before:

  ```bash
  git ls-tree --name-only origin/integration supabase/migrations/ | tail -3; ls supabase/migrations | tail -3
  ```

- Start with a few plain sentences: what was wrong, what changes, and what happens to rows that already exist.
- Make it safe to run twice: `CREATE OR REPLACE`, `IF NOT EXISTS`, `DROP POLICY IF EXISTS` before `CREATE POLICY`.
- Ask `public.has_permission(org_id, 'manage_tasks')` instead of listing roles. It covers custom seats as well as roles. Which role holds what is data, in `role_permissions`. For any one of several, use `public.has_any_permission(org_id, ARRAY['manage_travel', 'edit_roster'])`. Ask for the same ones as the route and the page: `is_org_officer` is true for 20 roles, so it lets a treasurer edit recruits. `22_exact_permissions.test.sql` fails when a new write rule uses it.
- For plain membership ask `public.is_org_member(org_id)`. It leaves out removed, invited and suspended people. If you must read `org_members` yourself, leave out the same three; "not removed" alone lets suspended people in.
- Take the chapter from the row being changed. Updates need `USING` and `WITH CHECK`, or a row can be moved into another chapter.
- `SECURITY DEFINER` functions skip access rules. Set `search_path = ''`, write full names (`public.tasks`), check the caller inside, and `REVOKE ALL ... FROM PUBLIC, anon`.
- A policy shows a whole row or none of it. To show someone part of a private record, return the safe columns from a function, as `224_member_appeals.sql` does.
- For "only once" rules use a unique index. Two requests at the same moment both pass a check made in code.
- Existing data may break a new constraint. Say in the header how old rows are handled, and don't delete them silently.

## Test it

Add `supabase/tests/database/NN_name.test.sql`; copy the shape of `18_member_appeals.test.sql`. Cover the person who should be allowed, a member who shouldn't, someone from another chapter, someone removed, and signed-out visitors where that applies.

An update blocked by a policy raises no error. It changes zero rows, so check the row afterwards instead of using `throws_ok`.

```bash
docker exec -i supabase_db_TouseOS psql -U postgres -v ON_ERROR_STOP=1 -1 < supabase/migrations/NNN_name.sql   # run it twice
docker exec supabase_db_TouseOS psql -U postgres -c "notify pgrst, 'reload schema'"   # new columns and functions
.claude/skills/change-database/scripts/db-test.sh NN_name   # one file; no name runs all
```

This applies the file to the local database only. It doesn't record it in `supabase_migrations.schema_migrations`; add the version there if you will use `supabase migration up` later.

## Hand it over

Say in the commit message and pull request whether the migration must run before the new code is deployed. Never run it on the hosted project yourself unless you are asked to.

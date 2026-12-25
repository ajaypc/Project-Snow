---
name: write-api-route
description: How TouseOS API routes and scheduled jobs are written - who may call them, loading lists, errors, alerts, private files. Use when adding or changing anything under app/api, moving a permission check from code to the database, or fixing a wrong total, a short list or export, a missing or doubled reminder, a file link that won't open, or a "URI too long" error.
---

# Write an API route

`docs/agents/foundation-ready.md` has copyable examples. This is what goes wrong most.

## Who may call it

Use `orgRoute` from `lib/api/org-route.ts` for anything inside a chapter. It checks sign-in, input and active membership.

Permissions come from the database, not from code. `lib/permissions.ts` holds only names.

- Refuse: pass `permission` to `orgRoute`, or `const denied = await requirePermission(supabase, orgId, "manage_tasks"); if (denied) return denied;`
- Vary the answer: `const can = await loadCan(supabase, orgId)`
- In a component: `usePermissions()` from `hooks/use-permissions.ts`

Don't compare role names. That ignores people who hold a permission through a custom seat.

When another id decides the chapter (a trip, a task), look the chapter up from that record. An `orgId` sent beside it may not belong to it.

`createClient()` acts as the signed-in person and follows access rules. `createServiceClient()` skips every rule, so use it only after checking the caller, and filter by `org_id` yourself. If the rule matters, enforce it in the database too (see the change-database skill).

## Lists

Two limits give wrong results, the first without any error:

1. One query returns at most 1,000 rows, whatever `.limit()` says. A total, export or reminder built on it is wrong once the list grows.
2. A few hundred ids in `.in()` make the address too long, and the request is refused.

`lib/supabase/paging.ts` handles both:

| Need | Use |
| --- | --- |
| Every row, for a total, export or decision | `fetchAllRows(() => supabase.from(...).select("id, ...").eq(...))` |
| Rows for a long list of ids | `fetchAllIn(ids, (batch) => ... .in("task_id", batch))` |
| Changing a long list of ids | loop over `inBatches(ids)` |
| One screenful with a page count | `fetchPage` |
| Only a number | `.select("id", { count: "exact", head: true })` |

Pass filters only (no order or limit), select `id`, and sort the result yourself. To filter by a parent, join instead of collecting ids: `.select("id, payments!inner(org_id)").eq("payments.org_id", orgId)`.

## Errors

Always read `error`. `const { data } = await ...` turns a failed read into an empty list, and then a total becomes $0, a reminder goes to people who already paid, or a sync writes zeros over a budget. If an answer from part of the data would mislead, stop and say so.

Inside `orgRoute`, `throw error` gives the person a plain sentence and logs the detail. Elsewhere use `dbError` from `lib/api/errors.ts`, or `logError` when the request carries on. Not `console.error`: both add the request's code, which leads to the person and page (`docs/agents/request-log.md`).

## Doing something once

Checking first and writing second lets two requests through together. Use a unique index, or put the condition in the update (`.eq("status", "pending").select("id")`) and look at what came back.

## Alerts

Use `notify()` from `lib/notifications.ts` with `to: { permission: "manage_housing" }`, and leave out the person who acted. Suspended members are left out unless you pass `includeSuspended`, which is for news about their own membership. Keep names and private details out of `title`, because it shows on lock screens. Check for a database trigger first: new charges, overdue charges and task assignments already add an alert, and a second one is a duplicate. The audit log is read by every officer except for the record types limited in migration 225, so an entry should point to a private record and not repeat what is in it.

## Files

Save the path, never a link; signed links expire. Upload and open through `lib/supabase/private-files.ts`, and check on every open that this person may see the record it belongs to. `openFile` in `lib/api/open-file.ts` sends the browser there.

## Downloads and scheduled jobs

- Build CSV rows with `csvRow` from `lib/csv.ts`. It stops spreadsheets running a cell as a formula.
- Jobs in `app/api/cron` start with `isAuthorizedCronRequest`, cover every chapter (pass `PLATFORM_WIDE` to `fetchAllRows`), must be safe to run twice, and must leave unfinished work for the next run.

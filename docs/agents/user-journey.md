# User journey and workflows

Table `user_journey` (migration 233) has one row for each page opened (`page`), form opened (`form`) and save (`save`). Two views make it readable:

- `user_journeys`: one row per visit (a browser tab), with the path the person took.
- `user_workflows`: one row per job: `done`, `refused` (400 to 499), `failed`, or `left` (the form was opened and left without a save).

Only the server and people with the database can read them: open them in Supabase under Table Editor, or use the SQL editor. No one in the app can, not even an owner.

```sql
-- What did people do today?
select started_at, person, role, group_name, path from user_journeys order by started_at desc limit 50;

-- Which jobs go wrong or are left unfinished most often?
select workflow, result, count(*), round(avg(extract(epoch from ended_at - started_at))) as seconds
from user_workflows group by 1, 2 order by 3 desc;
```

`request_id` on a job is the code in the [request log](request-log.md), which leads to the error.

## How it works

`components/providers/journey.tsx` notes page changes, `components/ui/modal.tsx` notes a form opening, and `lib/client/journey.ts` watches the page's saves. They go to `POST /api/journey` every 15 seconds and when the person leaves. Names for the jobs are in `WORKFLOWS` in `lib/journey.ts`. A route without a name is saved by its address.

## What is left out

- Anything typed, record ids, and everything after `?` in an address.
- Pages and saves in `PRIVATE` in `lib/journey.ts`: incident reports, votes, recruit evaluations, GreekMatch and help with dues. A row with a name and a time would show who sent an anonymous report. **Add a new page there if it promises to keep someone's name out of it.** For the same reason the request log writes no user on the Risk page.
- Signed-out visitors.

Rows are deleted after 90 days, and at once when the login is deleted. The privacy page says all of this, so change it too if you change what is kept.

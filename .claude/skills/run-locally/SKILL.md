---
name: run-locally
description: Run TouseOS on this computer with a local database and fake logins, rebuild the running copy, or try uncommitted code without disturbing it. Use whenever someone wants to start, open, log in to, restart, rebuild or demo the app, asks for a "stage" or a localhost link, or a change needs to be seen working in the real app, even if they don't say "run locally".
---

# Run TouseOS locally

Work only against the local database (`http://127.0.0.1:54321`). Never point a local run or a test script at the hosted project: it holds real members and real money.

## First time

1. Start Docker, then `supabase start`. It applies every file in `supabase/migrations`.
2. Create `.env.local` (git ignores it) from the names in `.env.example`. The app needs `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (values from `supabase status`) and `NEXT_PUBLIC_APP_URL=http://localhost:3000`. Event tickets and door codes also need `TICKET_HMAC_SECRET`; any random value works here (`openssl rand -hex 32`), and without it those requests fail in a production build. Leave Stripe, Twilio, Resend and push keys out, so nothing can be sent or charged.
3. Add three fake groups with one login per role:

   ```bash
   SEED_TEST_PASSWORD=<12+ characters> node scripts/seed-test-chapter.mjs --local
   ```

   Logins are `seed.<chapter|team|club>.<role>@example.test`, with dashes in the role: `seed.chapter.general-member@example.test`. Keep the password in `.env.local` as `SEED_TEST_PASSWORD`; don't put it in chat or commits.

## Run it

- `npm run dev` picks up edits, but the first load of each page is slow.
- `npm run build && npm run start` is faster to use and closer to production. The build takes minutes. Stop the running copy first, because both use `.next`, and don't edit source until the build has finished compiling.

A built copy shows the code it was built from. If a fix seems missing, check whether it was rebuilt since.

## Try uncommitted code beside the running copy

```bash
.claude/skills/run-locally/scripts/try-copy.sh start   # copies your changes into .claude/worktrees/try-copy
cd .claude/worktrees/try-copy && node node_modules/next/dist/bin/next dev -p 3001
.claude/skills/run-locally/scripts/try-copy.sh stop    # after stopping the server
```

Both copies share one local database. Run `start` again to pick up newer edits.

## Test data

- Sign in as the role the change is about, and as one that should be refused. The president can do almost everything, so passing as president proves little.
- Give rows you add a marker (`title = 'FLcheck'`), delete them afterwards, and count that none are left. Triggers also add rows to `notifications` and `audit_logs`.
- Overdue and "today" logic uses the chapter's time zone, not UTC. Late in the day those are different dates.

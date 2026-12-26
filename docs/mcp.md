# Ask TouseOS questions from an AI app (MCP)

Someone can connect an AI app such as Claude to TouseOS and ask in plain words: "who still owes dues?", "what do I have to do this week?". They sign in with their normal TouseOS login. The app can only read, and only what that person can see.

It is off unless a deployment turns it on.

## How it works

1. The AI app calls `/api/mcp` without a pass and gets a 401 that points to `/.well-known/oauth-protected-resource/api/mcp`.
2. That names the sign-in service, which is the Supabase project's OAuth server. The app sends the person there.
3. Supabase sends them to `/oauth/consent`. Signed-out people go through `/login` first. The page says what the app can and can't do.
4. After Allow, the app gets a pass for one hour and renews it by itself. It sends the pass with every question.
5. `/api/mcp` checks the pass, then queries the database as that person. The service key is never used.

People can disconnect an app under Profile > Sign-in > Connected AI apps. That works at once.

## What an app can ask

| Tool | Gives |
| --- | --- |
| `my_groups` | name, today's date, groups and roles |
| `my_summary` | what they owe, open tasks, events in the next 14 days |
| `list_data` | the kinds of data and their fields |
| `look_up` | rows, up to 200 at a time |
| `add_up` | counts and sums over every matching row |

`lib/mcp/catalog.ts` lists every table and column. Anything not listed can't be asked for.

## What keeps it safe

- The pass is a real sign-in pass, so an app could call the database directly with it. Migration 234 makes every such request read-only, hides private tables (messages, conduct cases, votes and others), and blocks files and other functions.
- The middleware refuses a connected app's pass as a sign-in cookie, because some routes save with the service key.
- `/api/mcp` refuses ordinary sign-ins, which are not read-only.
- An app that skips `/api/mcp` can still read tables and columns outside the list, but only what that person could read anyway.
- What members typed can hold text meant to steer the AI. The server tells the AI to treat it as data. Because nothing can be changed, the worst case is a wrong answer.
- The log has one `[mcp]` line per question: tool, kind of data, person, app and time. No questions or answers.

A new table with private records needs the `connected_apps_hidden` rule from migration 234. `26_connected_apps.test.sql` fails for the names it recognises.

## Turn it on

1. Run migration 234. It must come first.
2. In Supabase: Authentication > OAuth Server. Turn it on and set the authorization path to `/oauth/consent`. The Site URL must be the app's address.
3. Register each AI app there (OAuth Apps) with its exact return address, as a public client. Leave dynamic registration off, or anyone can add an app under any name.
4. Set `MCP_ENABLED=true` on the deployment and deploy.

For Claude Code, register `http://localhost:8976/callback`, then:

```bash
claude mcp add --transport http --client-id <client id> --callback-port 8976 touseos https://<app address>/api/mcp
```

Run `/mcp` in Claude Code to sign in.

Locally, `supabase/config.jsonc` already has the OAuth server on. Add `MCP_ENABLED=true` to `.env.local`, and open the app at `http://127.0.0.1:3000`, not `localhost`, because that is the local Site URL.

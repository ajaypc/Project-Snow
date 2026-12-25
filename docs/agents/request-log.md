# Request log

Every page and API request gets a short code, such as `4k7m2x9p`. The server writes one line when it finishes:

```
[request] {"id":"4k7m2x9p","method":"PATCH","status":500,"ms":84,"user":"…","org":"…","path":"/api/tasks"}
```

## Someone says "it didn't work"

Ask for the code. When the server fails, the app shows "If you ask for help, mention code …". Search the log for it:

- `[request]` says who, which chapter, which page, the result and the time it took in milliseconds.
- `[api] … (request 4k7m2x9p)` is the error behind it.
- `[crash]` is a page that didn't load. Its `code` is the one on the error screen.

Without a code, search for the person's user id. Their lines in order show what they did.

A refusal (400 to 499) shows no code, because the message already says why. It is still in the log, and the code is on the response as `x-request-id`.

## How fast pages open

When a signed-in person leaves a page they opened by address or reload, their browser sends what it measured:

```
[speed] {"id":"…","user":"…","org":"…","path":"/payments","ttfb":80,"fcp":410,"lcp":912,"inp":48,"cls":0.01}
```

`lcp` is the one to watch: milliseconds until the biggest part of the page shows. Under 2,500 is good. `ttfb` is the wait for the server, `inp` the slowest answer to a tap, and `cls` how much the page jumped (over 0.1 is bad). Moving around with the menu doesn't open a new page, so it isn't measured.

`node scripts/log-speed.mjs < server.log` lists the slowest pages and API calls.

## What is left out

- Who was on the Risk page or sent an incident report, because reports can be anonymous.
- Names, emails and anything typed. Only ids are written.
- Everything after `?` in an address.
- Private links: `/pay/…` is written as `/pay/[link]`. A new page that opens with a private link must be added to `PRIVATE_LINK` in `lib/request-id.ts`.
- Images, scripts, and pages the browser fetches ahead of a click.

`org` is the chapter the browser says is open, so it helps with searching and proves nothing. Never use the `x-log-…` headers to decide access.

## Where it goes

To the server's output: the terminal when run locally, Runtime Logs on Vercel. How long lines are kept is set there, not in the app.

What people changed is separate: that is `audit_logs`, shown on the Admin page.

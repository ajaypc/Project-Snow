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

## What is left out

- Names, emails and anything typed. Only ids are written.
- Everything after `?` in an address.
- Private links: `/pay/…` is written as `/pay/[link]`. A new page that opens with a private link must be added to `PRIVATE_LINK` in `lib/request-id.ts`.
- Images, scripts, and pages the browser fetches ahead of a click.

`org` is the chapter the browser says is open, so it helps with searching and proves nothing. Never use the `x-log-…` headers to decide access.

## Where it goes

To the server's output: the terminal when run locally, Runtime Logs on Vercel. How long lines are kept is set there, not in the app.

What people changed is separate: that is `audit_logs`, shown on the Admin page.

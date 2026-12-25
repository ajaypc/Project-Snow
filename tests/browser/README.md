# Browser tests

These open the real app in Chrome, signed in as each of the test logins: one for every role in a chapter, a team and a club.

## Run them

1. Start a local copy with the test logins in it (see the `run-locally` skill).
2. `npm run test:e2e`

They run against http://localhost:3000. For another port, set `BROWSER_TEST_URL=http://localhost:3001`. They refuse any address that isn't this computer.

Some useful parts:

| Command | What it runs |
| --- | --- |
| `npm run test:e2e -- login pictures` | The quick ones |
| `npm run test:e2e -- every-page -g "chapter treasurer"` | Every page for one person |
| `npm run test:e2e -- every-page -g "chapter"` | Every role in one kind of group |
| `npm run test:e2e -- pictures --update-snapshots` | Saves new pictures after a change you meant to make |

Every role takes a while, because each person opens about 35 pages. On a fast computer, `BROWSER_WORKERS=4` tests four people at a time instead of two.

## What they check

- **`every-page`**: each page in the person's menu opens, has a heading, finishes loading, asks the server for nothing the person can't have, and shows no broken text ("undefined", "NaN", a database code such as `in_progress`). The page's main button is there for people who can use it and not for the rest.
- **`login`**: signing in with the form, a wrong password, and a stranger who opens a private page.
- **`pictures`**: the login, dues and dashboard pages look the way they did. Look at the picture in `test-results/` before you save a new one.

## Adding a page or a button

A page is tested as soon as it is in the menu. For a page's main button, add a line to `buttons.ts` with the permission its **API route** asks for. Don't copy it from the page: the test is there to catch a page that disagrees with its route.

`SAVE_PAGE_TEXT=some-folder npm run test:e2e -- every-page` saves what each page says to each person, which helps when you review the wording.

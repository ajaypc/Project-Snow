/**
 * Every request gets a short code. It is on the response, in the server's
 * request log and beside each logged error, so "it didn't work, code 4k7m2x9p"
 * leads to what happened. See docs/agents/request-log.md.
 */
export const REQUEST_ID_HEADER = "x-request-id";
/** Set by the middleware for the log only. Never use them to decide access. */
export const LOG_USER_HEADER = "x-log-user";
export const LOG_ORG_HEADER = "x-log-org";

/** No i, l, o or u, which are easy to misread aloud. */
const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function newRequestId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => LETTERS[byte % 32]).join("");
}

export function isRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-hjkmnp-tv-z]{8}$/.test(value);
}

/** The value if it is an id, so nothing else a browser sends reaches the log. */
export function idOrNull(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

/** Pages opened with a private link: the link itself lets you in, so it stays out of the log. */
const PRIVATE_LINK = /^\/(pay|f|pnm-event|onboarding\/join-night|onboarding\/officer-invite)\/[^/]+/;

/** The address for the log: no query (it can hold names, emails and tokens) and no private link. */
export function pathForLog(url: string): string {
  const path = url.split(/[?#]/)[0];
  return path.replace(PRIVATE_LINK, (_, page) => `/${page}/[link]`).slice(0, 200);
}

/** The code of the last request our server failed, so the message on the page can show it. */
let last: { code: string; at: number } | null = null;

/** Long enough for the page to show its message, short enough not to blame an old failure. */
const RECENT_MS = 10_000;

export function rememberFailure(code: string, now = Date.now()): void {
  last = { code, at: now };
}

export function recentFailure(now = Date.now()): string | null {
  return last && now - last.at < RECENT_MS ? last.code : null;
}

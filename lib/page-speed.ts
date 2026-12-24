import { pathForLog } from "@/lib/request-id";

/**
 * What a browser measures while a page opens, in milliseconds:
 * ttfb: until the server's first byte. fcp: until anything shows.
 * lcp: until the biggest part shows. inp: the slowest answer to a tap or key.
 * cls is not a time: how much the page jumped around, 0 is best, over 0.1 is bad.
 */
export const SPEED_NAMES = ["ttfb", "fcp", "lcp", "inp", "cls"] as const;
export type SpeedName = (typeof SPEED_NAMES)[number];
export type PageSpeed = { path: string } & Partial<Record<SpeedName, number>>;

const TEN_MINUTES = 600_000;

/** Reads what a browser sent. Null when it isn't a page's speed. */
export function readPageSpeed(value: unknown): PageSpeed | null {
  if (!value || typeof value !== "object") return null;
  const sent = value as Record<string, unknown>;
  if (typeof sent.path !== "string" || !/^\/[\w\-./]*$/.test(sent.path)) return null;
  const speed: PageSpeed = { path: pathForLog(sent.path) };
  for (const name of SPEED_NAMES) {
    const n = sent[name];
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > TEN_MINUTES) continue;
    speed[name] = name === "cls" ? Math.round(n * 1000) / 1000 : Math.round(n);
  }
  return SPEED_NAMES.some((name) => speed[name] !== undefined) ? speed : null;
}

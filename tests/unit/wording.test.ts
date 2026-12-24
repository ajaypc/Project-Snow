/**
 * What people read when something goes wrong. A message says what didn't
 * happen and what to do next, in words a member would use.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/** Not for chapters: our own admin pages, the design playground, and pages that name the setup keys on purpose. */
const SKIP = /platform-admin|design-lab|integrations\/|supabase-config-alert|legal\//;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.tsx?$/.test(entry.name) && !SKIP.test(path) ? [path] : [];
  });
}

function find(dirs: string[], pattern: RegExp): string[] {
  return dirs.flatMap(files).flatMap((path) =>
    readFileSync(path, "utf8").split("\n").flatMap((line, i) => (pattern.test(line) ? [`${path}:${i + 1} ${line.trim().slice(0, 120)}`] : [])));
}

it("says what didn't work instead of \"Failed\"", () => {
  expect(find(["app/(app)", "app/(auth)", "components"], /(toast\w*|setError)\(.*"(Failed\b[^"]*|[A-Z]\w+ failed)"/)).toEqual([]);
});

it("never answers with a bare \"Forbidden\" or \"Unauthorized\"", () => {
  expect(find(["app/api", "lib"], /error: "(Forbidden|Unauthorized)"/)).toEqual([]);
});

it("keeps server settings and company names we build on out of messages", () => {
  expect(find(["app/(app)", "components"], /toast\w*(\.\w+)?\(.*"[^"]*(Supabase|Twilio|Plaid|API key|env var|[A-Z]+_KEY)[^"]*"/)).toEqual([]);
  expect(find(["app/api"], /error: "[^"]*(Supabase|Twilio|Plaid|env var|[A-Z]+_[A-Z]+_KEY)[^"]*"/).filter((f) => !f.includes("platform-admin"))).toEqual([]);
});

import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// Columns and joins that don't exist only fail when somebody uses the page, so the ones that broke before are named here.
const sources = execSync("git ls-files app lib components").toString().split("\n").filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(f, "utf8")] as const);
const selects = (table: string) => sources.flatMap(([file, text]) =>
  [...text.matchAll(new RegExp(`\\.from\\("${table}"\\)((?:(?!\\.from\\()[\\s\\S]){0,1500}?)\\.select\\(\\s*(["'\`])([\\s\\S]*?)\\2`, "g"))].map((m) => ({ file, columns: m[3] })));

describe("queries that ask for something the database doesn't have", () => {
  it("members are never joined to profiles or roster rows, which have no link to them", () => {
    expect(selects("org_members").length).toBeGreaterThan(20);
    expect(selects("org_members").filter((s) => /(^|[\s,])(member_)?profiles\s*[(!]/.test(s.columns))).toEqual([]);
  });
  it("a profile has no email and an incident has no title", () => {
    expect(selects("profiles").filter((s) => /\bemail\b/.test(s.columns))).toEqual([]);
    expect(selects("incident_reports").filter((s) => /\btitle\b/.test(s.columns))).toEqual([]);
  });
});

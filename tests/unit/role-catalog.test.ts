import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ROLE_LABELS } from "@/lib/permissions";

// The database role catalog (migration 220) and the app's ROLE_LABELS must list the same roles.
describe("role catalog", () => {
  const migration = readFileSync(resolve("supabase/migrations/220_role_catalog.sql"), "utf8");
  const seeded = new Map(
    [...migration.matchAll(/^\s*\('([a-z_]+)', '([^']+)'\)/gm)].map((m) => [m[1], m[2]] as const),
  );

  it("seeds every app role, and no others", () => {
    expect([...seeded.keys()].sort()).toEqual(Object.keys(ROLE_LABELS).sort());
  });

  it("uses the same labels as the app", () => {
    for (const [key, label] of Object.entries(ROLE_LABELS)) {
      expect(seeded.get(key), key).toBe(label);
    }
  });
});

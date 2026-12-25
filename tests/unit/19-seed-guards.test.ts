import { describe, expect, it } from "vitest";
import { GREEK_ROLES, SPORTS_ROLES } from "@/lib/permissions";
import {
  CLUB_ROLE_KEYS,
  GREEK_ROLE_KEYS,
  LOCAL_FLAG,
  PRODUCTION_PROJECT_REF,
  SEED_EMAIL_DOMAIN,
  SEED_ORGS,
  SPORTS_ROLE_KEYS,
  STAGE_FLAG,
  STAGE_ORIGIN,
  STAGE_PROJECT_REF,
  SeedStopped,
  findSeedTargetProblems,
  main,
  plannedLogins,
  resolveTarget,
} from "@/scripts/seed-test-chapter.mjs";

function jwt(payload: Record<string, unknown>): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "HS256", typ: "JWT" })}.${enc(payload)}.signature`;
}

// Shape of the key the local Supabase CLI prints (no project ref).
const LOCAL_KEY = jwt({ iss: "supabase-demo", role: "service_role" });
const LOCAL_URL = "http://127.0.0.1:54321";

function check(overrides: {
  argv?: string[];
  env?: Record<string, string | undefined>;
  url?: string | null;
  key?: string | null;
} = {}) {
  return findSeedTargetProblems({
    argv: overrides.argv ?? [LOCAL_FLAG],
    env: overrides.env ?? {},
    url: overrides.url === undefined ? LOCAL_URL : overrides.url,
    key: overrides.key === undefined ? LOCAL_KEY : overrides.key,
  });
}

describe("seed-test-chapter local-only guards", () => {
  it("allows a local database when asked with the local flag", () => {
    expect(check()).toEqual([]);
    expect(check({ url: "http://localhost:54321" })).toEqual([]);
    expect(check({ url: "http://[::1]:54321" })).toEqual([]);
    expect(check({ key: "sb_secret_localonlyexample" })).toEqual([]);
  });

  it("refuses without the explicit local flag", () => {
    expect(check({ argv: [] }).join(" ")).toMatch(/--local/);
  });

  it("refuses a hosted Supabase address", () => {
    expect(check({ url: `https://${PRODUCTION_PROJECT_REF}.supabase.co` }).length).toBeGreaterThan(0);
    expect(check({ url: "https://someotherproject.supabase.co" }).join(" ")).toMatch(/not on this computer/);
    expect(check({ url: "http://10.0.0.5:54321" }).join(" ")).toMatch(/not on this computer/);
    expect(check({ url: "http://localhost.evil.example:54321" }).join(" ")).toMatch(/not on this computer/);
  });

  it("refuses when the production project ref appears anywhere it can", () => {
    expect(check({ url: `http://localhost:54321/${PRODUCTION_PROJECT_REF}` }).join(" ")).toMatch(/live project/);
    expect(check({ key: `prefix-${PRODUCTION_PROJECT_REF}` }).join(" ")).toMatch(/live project/);
    expect(check({ key: jwt({ ref: PRODUCTION_PROJECT_REF, role: "service_role" }) }).length).toBeGreaterThan(0);
    expect(
      check({ env: { NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co` } }).join(" "),
    ).toMatch(/live project/);
  });

  it("refuses a production key stored in any Supabase setting, even base64-encoded", () => {
    const prodAnon = jwt({ ref: PRODUCTION_PROJECT_REF, role: "anon" });
    expect(check({ env: { NEXT_PUBLIC_SUPABASE_ANON_KEY: prodAnon } }).join(" ")).toMatch(/live project/);
  });

  it("refuses look-alike addresses and accepts real loopback forms", () => {
    for (const url of [
      "http://localhost:54321@evil.example",
      "http://localhost.:54321",
      "http://[::ffff:127.0.0.1]:54321",
    ]) {
      expect(check({ url }).length, url).toBeGreaterThan(0);
    }
    for (const url of ["http://[0:0:0:0:0:0:0:1]:54321", "http://127.1:54321"]) {
      expect(check({ url }), url).toEqual([]);
    }
  });

  it("refuses a key from any hosted project", () => {
    expect(check({ key: jwt({ ref: "abcdefghijklmnop", role: "service_role" }) }).join(" ")).toMatch(/hosted project/);
  });

  it("refuses a key that is not a service key", () => {
    expect(check({ key: jwt({ iss: "supabase-demo", role: "anon" }) }).join(" ")).toMatch(/not a service key/);
  });

  it("refuses in production or on Vercel", () => {
    expect(check({ env: { NODE_ENV: "production" } }).join(" ")).toMatch(/production/);
    expect(check({ env: { VERCEL: "1" } }).join(" ")).toMatch(/Vercel/);
    expect(check({ env: { VERCEL_ENV: "preview" } }).join(" ")).toMatch(/Vercel/);
    expect(check({ env: { VERCEL: "" } }).join(" ")).toMatch(/Vercel/);
    expect(check({ env: { NODE_ENV: " Production " } }).join(" ")).toMatch(/production/);
  });

  it("refuses when the address or key is missing or malformed", () => {
    expect(check({ url: null }).length).toBeGreaterThan(0);
    expect(check({ key: null }).length).toBeGreaterThan(0);
    expect(check({ url: "not a url" }).length).toBeGreaterThan(0);
    expect(check({ url: "ftp://127.0.0.1:54321" }).length).toBeGreaterThan(0);
    expect(check({ url: "http://user:pass@127.0.0.1:54321" }).length).toBeGreaterThan(0);
  });
});

describe("seed-test-chapter main", () => {
  it("stops before touching any database when a guard trips", async () => {
    await expect(
      main(["--local"], { SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: LOCAL_KEY }),
    ).rejects.toBeInstanceOf(SeedStopped);
    await expect(
      main([], { SUPABASE_URL: LOCAL_URL, SUPABASE_SERVICE_ROLE_KEY: LOCAL_KEY }),
    ).rejects.toThrow(/--local/);
  });

  it("stops when no test password is set", async () => {
    await expect(
      main(["--local"], { SUPABASE_URL: LOCAL_URL, SUPABASE_SERVICE_ROLE_KEY: LOCAL_KEY }),
    ).rejects.toThrow(/SEED_TEST_PASSWORD/);
  });
});

describe("seed-test-chapter plan", () => {
  it("matches the role lists the app defines", () => {
    expect(GREEK_ROLE_KEYS).toEqual(GREEK_ROLES);
    expect(SPORTS_ROLE_KEYS).toEqual(SPORTS_ROLES);
    expect(CLUB_ROLE_KEYS).toEqual(GREEK_ROLES);
  });

  it("makes one fake login per role per group, every group with an owner", () => {
    const logins = plannedLogins();
    const emails = logins.map((l) => l.email);
    expect(new Set(emails).size).toBe(emails.length);
    expect(emails.every((e) => e.endsWith(`@${SEED_EMAIL_DOMAIN}`))).toBe(true);
    for (const org of SEED_ORGS) {
      const roles = logins.filter((l) => l.seedKey === org.seedKey).map((l) => l.role);
      expect(new Set(roles).size).toBe(roles.length);
      expect(roles).toContain("owner");
    }
    expect(SEED_ORGS.map((o) => o.type).sort()).toEqual(["club_sports", "fraternity", "general_org"]);
  });
});

describe("seed-test-chapter --stage", () => {
  const stage = { argv: [STAGE_FLAG], url: STAGE_ORIGIN, key: "sb_secret_stageexample" };

  it("allows the stage project with its secret key", () => {
    expect(check(stage)).toEqual([]);
    expect(check({ ...stage, key: jwt({ role: "service_role", ref: STAGE_PROJECT_REF }) })).toEqual([]);
  });

  it("always uses the stage address, whatever the settings say", () => {
    const target = resolveTarget({ SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: "k" }, [STAGE_FLAG]);
    expect(target.url).toBe(STAGE_ORIGIN);
    expect(STAGE_PROJECT_REF).not.toBe(PRODUCTION_PROJECT_REF);
  });

  it("refuses any other address, hosted or local", () => {
    for (const url of [`https://${PRODUCTION_PROJECT_REF}.supabase.co`, "https://someotherproject.supabase.co", `${STAGE_ORIGIN}.evil.example`, LOCAL_URL]) {
      expect(check({ ...stage, url }).join(" ")).toMatch(/not the stage project/);
    }
  });

  it("refuses another project's key, a public key and a missing key", () => {
    expect(check({ ...stage, key: jwt({ role: "service_role", ref: PRODUCTION_PROJECT_REF }) }).join(" ")).toMatch(/live project/);
    expect(check({ ...stage, key: LOCAL_KEY }).join(" ")).toMatch(/not the stage project's secret key/);
    expect(check({ ...stage, key: "sb_publishable_example" }).join(" ")).toMatch(/not the stage project's secret key/);
    expect(check({ ...stage, key: jwt({ role: "anon", ref: STAGE_PROJECT_REF }) }).join(" ")).toMatch(/not a service key/);
    expect(check({ ...stage, key: null }).join(" ")).toMatch(/secret key/);
  });

  it("refuses when live project settings are around, or both flags are given", () => {
    expect(check({ ...stage, env: { DATABASE_URL: `postgres://x@db.${PRODUCTION_PROJECT_REF}.supabase.co` } }).join(" ")).toMatch(/live project/);
    expect(check({ ...stage, argv: [STAGE_FLAG, LOCAL_FLAG] }).join(" ")).toMatch(/not both/);
  });

  it("does not let --local reach the stage project", () => {
    expect(check({ url: STAGE_ORIGIN }).join(" ")).toMatch(/not on this computer/);
  });

  it("sends requests only to the stage project", async () => {
    const asked: string[] = [];
    const fake = (async (input: RequestInfo | URL) => {
      asked.push(new URL(String(input instanceof Request ? input.url : input)).origin);
      return new Response("{}", { status: 500, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    await expect(main([STAGE_FLAG], { SUPABASE_URL: LOCAL_URL, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_stageexample", SEED_TEST_PASSWORD: "twelve-chars-or-more" }, { fetch: fake })).rejects.toThrow(SeedStopped);
    expect(new Set(asked)).toEqual(new Set([STAGE_ORIGIN]));
  });
});

import { readFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { test as base, type Page } from "@playwright/test";
import type { ProductId } from "@/lib/org-product";
import { GREEK_ROLES, SPORTS_ROLES, type Permission } from "@/lib/permissions";

export type Group = "chapter" | "team" | "club";
export interface Person { group: Group; role: string; email: string; name: string }

export const PRODUCT: Record<Group, ProductId> = { chapter: "greek", team: "sports", club: "club" };

// The same lists as scripts/seed-test-chapter.mjs, which tests/unit/19-seed-guards.test.ts keeps in step.
const ROLES: Record<Group, readonly string[]> = {
  chapter: GREEK_ROLES,
  team: ["owner", ...SPORTS_ROLES],
  club: GREEK_ROLES,
};

/** One login for every role in every kind of group. */
export const PEOPLE: Person[] = (Object.keys(ROLES) as Group[]).flatMap((group) =>
  ROLES[group].map((role) => ({
    group,
    role,
    email: `seed.${group}.${role.replace(/_/g, "-")}@example.test`,
    name: `${group} ${role.replace(/_/g, " ")}`,
  })),
);

export function person(group: Group, role: string): Person {
  const found = PEOPLE.find((p) => p.group === group && p.role === role);
  if (!found) throw new Error(`No test login for ${group} ${role}`);
  return found;
}

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** From the environment, or from .env.local. */
function setting(name: string): string {
  let value = process.env[name];
  if (!value) {
    try {
      const line = readFileSync(".env.local", "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
      value = line?.slice(name.length + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
    } catch { /* no file */ }
  }
  if (!value) throw new Error(`${name} is missing. Set it in .env.local.`);
  return value;
}

export function assertLocal(address: string): void {
  if (!LOCAL.has(new URL(address).hostname)) throw new Error("Browser tests only run against a local copy.");
}

/** Signs in without the form, which has its own test. */
export async function signIn(page: Page, who: Person, baseURL: string): Promise<SupabaseClient> {
  const url = setting("NEXT_PUBLIC_SUPABASE_URL");
  assertLocal(url);
  assertLocal(baseURL);
  const jar = new Map<string, string>();
  const db = createServerClient(url, setting("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list: { name: string; value: string }[]) => list.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await db.auth.signInWithPassword({ email: who.email, password: password() });
  if (error) throw new Error(`Couldn't sign in as ${who.name}: ${error.message}. Run scripts/seed-test-chapter.mjs.`);
  await page.context().addCookies([...jar].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: baseURL })));
  return db as unknown as SupabaseClient;
}

export const password = () => setting("SEED_TEST_PASSWORD");

/** What the database lets this person do, through their role or a seat. */
export async function permissionsOf(db: SupabaseClient): Promise<Set<Permission>> {
  const { data: { user } } = await db.auth.getUser();
  const { data: membership, error } = await db.from("org_members").select("org_id").eq("user_id", user!.id).single();
  if (error) throw error;
  const { data, error: failed } = await db.rpc("effective_permissions", { p_org_id: membership.org_id });
  if (failed) throw failed;
  return new Set(data as Permission[]);
}

/** Every page gets checked for a crash or a failed request while it is open. */
export const test = base;

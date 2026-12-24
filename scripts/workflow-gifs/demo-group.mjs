/**
 * A made-up group for one recording, on the local database only. Every login is
 * demo.<workflow>.<first name>@example.test, and removing the demo deletes only
 * those logins and the groups they own, so nothing else is touched.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function assertLocal(address) {
  if (!LOCAL.has(new URL(address).hostname)) throw new Error("Workflow GIFs are only recorded on a local copy.");
}

function setting(name) {
  const line = process.env[name] ? null : readFileSync(".env.local", "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
  const value = process.env[name] ?? line?.slice(name.length + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
  if (!value) throw new Error(`${name} is missing. Set it in .env.local.`);
  return value;
}

const url = setting("NEXT_PUBLIC_SUPABASE_URL");
assertLocal(url);
export const db = createClient(url, setting("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
/** Made up for each run and never shown. */
export const password = randomBytes(18).toString("base64url");

const must = ({ data, error }, what) => {
  if (error) throw new Error(`Could not ${what}: ${error.message}`);
  return data;
};

export const demoEmail = (workflow, name) => `demo.${workflow}.${name.split(" ")[0].toLowerCase()}@example.test`;

export async function signInCookies(email, baseURL) {
  const jar = new Map();
  const client = createServerClient(url, setting("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (list) => list.forEach((c) => jar.set(c.name, c.value)) },
  });
  must(await client.auth.signInWithPassword({ email, password }), `sign in as ${email}`);
  return [...jar].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: baseURL }));
}

/** @param people list of [full name, role]; the first one owns the group. */
export async function makeGroup(workflow, { name, type, settings = {} }, people) {
  const org = must(await db.from("organizations").insert({
    name, type, campus: "Texas A&M University", primary_color: "#500000", secondary_color: "#FFFFFF", contact_email: `demo.${workflow}@example.test`, settings: { demo_workflow: workflow, ...settings },
  }).select("id, invite_code").single(), "make the group");
  const ids = {};
  for (const [fullName, role] of people) {
    const email = demoEmail(workflow, fullName);
    const { user } = must(await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } }), `make ${email}`);
    must(await db.from("profiles").upsert({ id: user.id, full_name: fullName }, { onConflict: "id" }), "save a profile");
    const [row] = must(await db.from("member_profiles")
      .insert({ org_id: org.id, user_id: user.id, full_name: fullName, email, role, membership_status: "active" }).select("id"), "add to the roster");
    must(await db.from("org_members").insert({ org_id: org.id, user_id: user.id, role, status: "active" }), "add a member");
    ids[fullName] = { userId: user.id, memberId: row.id };
  }
  return { ...org, ids };
}

export async function removeDemo(workflow) {
  const users = [];
  for (let page = 1; ; page++) {
    const { users: found } = must(await db.auth.admin.listUsers({ page, perPage: 200 }), "list logins");
    users.push(...found.filter((u) => u.email?.startsWith(`demo.${workflow}.`) && u.email.endsWith("@example.test")));
    if (found.length < 200) break;
  }
  const made = must(await db.from("organizations").select("id").eq("settings->>demo_workflow", workflow), "find the demo group");
  // The sign up recording makes its group in the app, so it is found through its owner.
  const owned = users.length
    ? must(await db.from("org_members").select("org_id").eq("role", "owner").in("user_id", users.map((u) => u.id)), "find the demo group")
    : [];
  for (const id of new Set([...made.map((o) => o.id), ...owned.map((o) => o.org_id)])) {
    const { data: files } = await db.storage.from("receipts").list(`${id}/receipts`);
    if (files?.length) await db.storage.from("receipts").remove(files.map((f) => `${id}/receipts/${f.name}`));
    must(await db.from("organizations").delete().eq("id", id), "delete the demo group");
  }
  for (const user of users) must(await db.auth.admin.deleteUser(user.id), `delete ${user.email}`);
}

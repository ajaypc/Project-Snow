import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { connectedAppId } from "@/lib/mcp/app-pass";
import { isOrgSuspended } from "@/lib/platform-feature-flags";
import { getSupabaseAnonKeyForServer, getSupabaseUrlForServer } from "@/lib/supabase/public-config";

/** A group the person is in, and what they may do there. */
export interface Group {
  id: string;
  name: string;
  type: string;
  timeZone: string;
  role: string;
  memberId: string | null;
  permissions: ReadonlySet<string>;
}

export interface Reader {
  supabase: SupabaseClient;
  userId: string;
  /** The connected app, for the log. */
  clientId: string;
}

/** Off unless this deployment turns it on, along with the OAuth server of its Supabase project (docs/mcp.md). */
export function isMcpEnabled(): boolean {
  return process.env.MCP_ENABLED === "true";
}

/**
 * Who sent this request, or null. The pass is checked with the sign-in
 * service each time, so disconnecting an app stops it at once. Only passes
 * given to connected apps count: the database makes those read-only
 * (migration 234), and an ordinary sign-in is not.
 */
export async function readerFrom(request: Request): Promise<Reader | null> {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const clientId = connectedAppId(token);
  if (!token || !clientId) return null;

  const supabase = createClient(getSupabaseUrlForServer(), getSupabaseAnonKeyForServer(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await supabase.auth.getUser(token);
  return error || !data.user ? null : { supabase, userId: data.user.id, clientId };
}

/** The person's groups. Leaves out groups they were removed or suspended from, and groups that are switched off. */
export async function loadGroups({ supabase, userId }: Reader): Promise<Group[]> {
  const [members, profiles] = await Promise.all([
    supabase.from("org_members").select("org_id, role, organizations(name, type, timezone, settings)")
      .eq("user_id", userId).not("status", "in", "(removed,pending_invite,suspended)"),
    supabase.from("member_profiles").select("id, org_id").eq("user_id", userId),
  ]);
  if (members.error) throw members.error;
  if (profiles.error) throw profiles.error;

  const memberIds = new Map((profiles.data ?? []).map((p) => [String(p.org_id), String(p.id)]));
  const groups = await Promise.all((members.data ?? []).map(async (row): Promise<Group | null> => {
    const org = row.organizations as unknown as { name: string; type: string; timezone: string | null; settings: unknown } | null;
    if (!org || isOrgSuspended(org.settings)) return null;
    const { data, error } = await supabase.rpc("effective_permissions", { p_org_id: row.org_id });
    if (error) throw error;
    return {
      id: String(row.org_id), name: org.name, type: org.type, timeZone: org.timezone || "America/Chicago", role: String(row.role),
      memberId: memberIds.get(String(row.org_id)) ?? null, permissions: new Set(((data ?? []) as unknown[]).map(String)),
    };
  }));
  return groups.filter((g) => g !== null).sort((a, b) => a.name.localeCompare(b.name));
}

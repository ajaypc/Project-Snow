import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { Can, Permission, RoleName } from "@/lib/permissions";

export async function getMemberRole(
  supabase: SupabaseClient,
  userId: string,
  orgId: string,
): Promise<RoleName | null> {
  const { data } = await supabase
    .from("org_members")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .not("status", "in", "(removed,pending_invite,suspended)")
    .maybeSingle();
  return (data?.role as RoleName) ?? null;
}

const REFUSED = "You don't have permission to do this.";
const refuse = (message: string) => NextResponse.json({ error: message }, { status: 403 });
const checkFailed = () => NextResponse.json({ error: "Couldn't check your access. Try again." }, { status: 503 });

/**
 * What the signed-in caller may do in an organization, from the database: their
 * role's permissions plus those of the seats they hold. Pass the caller's own
 * client, never the service client. `null` when it could not be looked up.
 */
async function loadPermissions(supabase: SupabaseClient, orgId: string): Promise<Set<string> | null> {
  const { data, error } = await supabase.rpc("effective_permissions", { p_org_id: orgId });
  if (error) return null;
  return new Set(((data ?? []) as unknown[]).map(String));
}

/** Null when the caller holds the permission; otherwise the refusal to return. */
export async function requirePermission(
  supabase: SupabaseClient,
  orgId: string,
  permission: Permission,
  message = REFUSED,
): Promise<NextResponse | null> {
  const { data, error } = await supabase.rpc("has_permission", {
    p_org_id: orgId,
    p_permission: permission,
  });
  if (error) return checkFailed();
  return data === true ? null : refuse(message);
}

/** Null when the caller holds at least one of the permissions; otherwise the refusal to return. */
export async function requireAnyPermission(
  supabase: SupabaseClient,
  orgId: string,
  permissions: readonly Permission[],
  message = REFUSED,
): Promise<NextResponse | null> {
  const held = await loadPermissions(supabase, orgId);
  if (!held) return checkFailed();
  return permissions.some((p) => held.has(p)) ? null : refuse(message);
}

/**
 * The same check when the request only names a record: the chapter comes from
 * the record, never from the browser.
 */
export async function requireRecordPermission(
  supabase: SupabaseClient,
  table: string,
  id: string,
  permissions: readonly Permission[],
): Promise<NextResponse | null> {
  const { data, error } = await supabase.from(table).select("org_id").eq("id", id).maybeSingle();
  if (error) return checkFailed();
  if (!data) return NextResponse.json({ error: "We couldn't find that." }, { status: 404 });
  return requireAnyPermission(supabase, String(data.org_id), permissions);
}

/**
 * For answers that vary with access (what to include, which buttons to show)
 * instead of refusing. Every answer is no when access can't be looked up.
 */
export async function loadCan(supabase: SupabaseClient, orgId: string): Promise<Can> {
  const held = await loadPermissions(supabase, orgId);
  return (permission) => held?.has(permission) ?? false;
}

export async function requireEventPermission(
  supabase: SupabaseClient,
  eventId: string,
  permission: Permission,
): Promise<NextResponse | null> {
  const { data, error } = await supabase.rpc("has_event_permission", {
    p_event_id: eventId,
    p_permission: permission,
  });
  if (error) return checkFailed();
  return data === true ? null : refuse(REFUSED);
}

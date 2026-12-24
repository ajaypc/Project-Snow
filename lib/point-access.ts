import type { SupabaseClient } from "@supabase/supabase-js";
import type { Permission } from "@/lib/permissions";

/** Any of these lets someone award points and decide point requests. */
export const POINT_MANAGERS: readonly Permission[] = ["manage_events", "edit_roster"];

export async function getMemberProfileForUser(
  supabase: SupabaseClient,
  orgId: string,
  userId: string,
) {
  const { data } = await supabase
    .from("member_profiles")
    .select("id, full_name, user_id")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .maybeSingle();
  return data;
}

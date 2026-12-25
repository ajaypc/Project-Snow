import type { SupabaseClient } from "@supabase/supabase-js";
import type { Permission } from "@/lib/permissions";

/** Any of these lets someone award points and decide point requests. */
export const POINT_MANAGERS: readonly Permission[] = ["manage_events", "edit_roster"];

/** Any of these lets someone put points on a task. The database checks it too (migration 223). */
export const TASK_REWARD_SETTERS: readonly Permission[] = ["manage_tasks", "manage_points"];
export const TASK_REWARD_REFUSED = "Only people who manage tasks or points can set a reward.";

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

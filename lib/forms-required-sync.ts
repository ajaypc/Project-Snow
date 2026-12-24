import { createServiceClient } from "@/lib/supabase/server";

/**
 * Keep member_profiles.forms_required aligned with count of required forms.
 * Written by the server: whoever manages forms may not be able to edit the
 * roster. Check the caller's access before calling this.
 */
export async function syncFormsRequiredCount(orgId: string) {
  const supabase = await createServiceClient();
  const { count } = await supabase
    .from("forms")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("is_required", true);

  await supabase
    .from("member_profiles")
    .update({ forms_required: count ?? 0 })
    .eq("org_id", orgId)
    .in("membership_status", ["active", "new_member"]);
}

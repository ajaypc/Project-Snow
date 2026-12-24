import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAnyPermission } from "@/lib/api-org-role";
import type { Permission } from "@/lib/permissions";

/** Who manages a Greek trip (roster, drivers, waiver, confirmations). Same rule as the trip page. */
export const TRIP_MANAGERS: readonly Permission[] = ["manage_travel", "edit_roster"];

/** Who manages forms (signers, reminders, exports). Same rule as /api/forms/remind. */
export const FORM_MANAGERS: readonly Permission[] = ["manage_org_settings", "manage_documents"];

/**
 * For routes that change a trip or anything on it. Looks up the trip's own
 * chapter (never the one sent with the request) and checks the person manages
 * travel there. The database rule (migration 153) checks the same thing.
 */
export async function tripManagerCheck(
  supabase: SupabaseClient,
  tripId: string,
  orgIdFromRequest?: string | null,
): Promise<{ ok: true; orgId: string } | { ok: false; status: number; error: string }> {
  const { data: trip } = await supabase.from("greek_travel_trips").select("org_id").eq("id", tripId).maybeSingle();
  if (!trip?.org_id || (orgIdFromRequest && orgIdFromRequest !== trip.org_id)) {
    return { ok: false, status: 404, error: "We couldn't find that trip." };
  }
  const denied = await requireAnyPermission(supabase, String(trip.org_id), TRIP_MANAGERS, "Only trip organizers can change this trip.");
  if (denied) return { ok: false, status: denied.status, error: (await denied.json()).error };
  return { ok: true, orgId: String(trip.org_id) };
}

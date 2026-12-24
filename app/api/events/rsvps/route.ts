import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAllIn } from "@/lib/supabase/paging";
import { loadCan } from "@/lib/api-org-role";

/** Bulk RSVP data for reports and engagement dashboards. */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("org_id");
  const eventIdsParam = searchParams.get("event_ids");
  const checkedInOnly = searchParams.get("checked_in") === "true";
  const withRelations = searchParams.get("expand") === "1";

  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  const can = await loadCan(supabase, orgId);
  if (!can("view_reports") && !can("manage_events") && !can("view_roster")) {
    const { data: mp } = await supabase
      .from("member_profiles")
      .select("id")
      .eq("org_id", orgId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!mp) return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }

  let eventIds: string[] = [];
  if (eventIdsParam) {
    eventIds = eventIdsParam.split(",").map((s) => s.trim()).filter(Boolean);
  } else {
    const { data: events } = await supabase.from("events").select("id").eq("org_id", orgId);
    eventIds = (events ?? []).map((e) => e.id);
  }

  if (eventIds.length === 0) {
    return NextResponse.json({ rsvps: [], counts: {} });
  }

  const columns = withRelations
    ? "*, events(title, starts_at), member_profiles(full_name)"
    : "id, member_id, event_id, checked_in, status";
  const { data, error } = await fetchAllIn(eventIds, (ids) => {
    const query = supabase.from("event_rsvps").select(columns).in("event_id", ids);
    return checkedInOnly ? query.eq("checked_in", true) : query;
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rsvps = (data ?? []) as unknown as Array<{ event_id: string; status?: string; checked_in?: boolean }>;
  const counts: Record<string, { going: number; checkedIn: number }> = {};
  for (const id of eventIds) counts[id] = { going: 0, checkedIn: 0 };
  for (const r of rsvps) {
    if (!counts[r.event_id]) counts[r.event_id] = { going: 0, checkedIn: 0 };
    if (r.status === "going") counts[r.event_id].going += 1;
    if (r.checked_in) counts[r.event_id].checkedIn += 1;
  }

  return NextResponse.json({ rsvps, counts });
}

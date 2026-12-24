import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paging";
import { loadCan, requireAnyPermission } from "@/lib/api-org-role";
import { DEFAULT_ELIGIBILITY_MIN, getEligibilityMin, getPointRules } from "@/lib/attendance-points";
import { getMemberProfileForUser, POINT_MANAGERS } from "@/lib/point-access";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const orgId = new URL(request.url).searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  const isOfficer = POINT_MANAGERS.some(await loadCan(supabase, orgId));

  let memberId: string | null = null;
  if (!isOfficer) {
    const profile = await getMemberProfileForUser(supabase, orgId, user.id);
    if (!profile) return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
    memberId = profile.id;
  }

  const [entriesRes, rules, eligibilityMin] = await Promise.all([
    // Every entry, not the latest few: the page adds them up for the standings.
    fetchAllRows(() => {
      const query = supabase.from("member_point_entries").select("*").eq("org_id", orgId);
      return memberId ? query.eq("member_id", memberId) : query;
    }),
    getPointRules(supabase, orgId),
    getEligibilityMin(supabase, orgId),
  ]);

  if (entriesRes.error) {
    return NextResponse.json({ error: entriesRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    entries: entriesRes.data.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
    rules,
    eligibilityMin: eligibilityMin ?? DEFAULT_ELIGIBILITY_MIN,
    isOfficer,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { orgId, memberId, points, reason, entryType, category } = await request.json();
  if (!orgId || !memberId || points == null) {
    return NextResponse.json({ error: "orgId, memberId, and points required" }, { status: 400 });
  }

  const denied = await requireAnyPermission(supabase, orgId, POINT_MANAGERS);
  if (denied) return denied;

  const { data, error } = await supabase.from("member_point_entries").insert({
    org_id: orgId,
    member_id: memberId,
    points: parseInt(String(points), 10),
    reason: reason || "Manual award",
    category: category?.trim() || null,
    entry_type: entryType ?? "earned",
    created_by: user.id,
  }).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}

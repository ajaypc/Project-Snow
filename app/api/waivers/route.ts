import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireAnyPermission } from "@/lib/api-org-role";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const orgId = new URL(request.url).searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  const denied = await requireAnyPermission(supabase, orgId, ["view_reports", "edit_roster"]);
  if (denied) return denied;

  const { data, error } = await supabase
    .from("sports_waivers")
    .select("*, member_profiles(full_name)")
    .eq("org_id", orgId);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { orgId, waiverType, memberId } = await request.json();
  if (!orgId || !waiverType) {
    return NextResponse.json({ error: "orgId and waiverType required" }, { status: 400 });
  }

  let targetMemberId = memberId;
  if (!targetMemberId) {
    const { data: mp } = await supabase
      .from("member_profiles")
      .select("id")
      .eq("org_id", orgId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!mp) return NextResponse.json({ error: "We couldn't find that member." }, { status: 404 });
    targetMemberId = mp.id;
  } else {
    const { data: own } = await supabase
      .from("member_profiles")
      .select("id")
      .eq("id", targetMemberId)
      .eq("org_id", orgId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!own) {
      const denied = await requireAnyPermission(supabase, orgId, ["manage_waivers", "edit_roster", "manage_forms"]);
      if (denied) return denied;
    }
  }

  const { data, error } = await supabase
    .from("sports_waivers")
    .upsert(
      {
        org_id: orgId,
        member_id: targetMemberId,
        waiver_type: waiverType,
        status: "completed",
        signed_at: new Date().toISOString(),
      },
      { onConflict: "org_id,member_id,waiver_type" },
    )
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

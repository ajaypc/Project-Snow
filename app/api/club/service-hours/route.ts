import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paging";
import { loadCan, requirePermission } from "@/lib/api-org-role";
import { getProductId } from "@/lib/org-product";

async function isClubMember(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, orgId: string) {
  const { data: m } = await supabase
    .from("org_members")
    .select("organizations(type)")
    .eq("user_id", userId)
    .eq("org_id", orgId)
    .neq("status", "removed")
    .single();

  const orgType = String(((m?.organizations as unknown) as Record<string, unknown>)?.type ?? "");
  return Boolean(m) && getProductId(orgType) === "club";
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const orgId = new URL(request.url).searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  if (!(await isClubMember(supabase, user.id, orgId))) {
    return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }

  const { data, error } = await fetchAllRows(() => supabase
    .from("club_service_hours")
    .select("*, member_profiles(full_name)")
    .eq("org_id", orgId));

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Newest first; entries with no date come first, as before.
  return NextResponse.json(data.sort((a, b) => String(b.event_date ?? "9999").localeCompare(String(a.event_date ?? "9999"))));
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const {
    orgId, memberId, memberName, hours, activity, eventDate,
    organizationServed, serviceType, activityNotes,
  } = await request.json();

  const orgServed = String(organizationServed ?? "").trim();
  const type = String(serviceType ?? "").trim();
  const notes = String(activityNotes ?? "").trim();
  const activityText =
    String(activity ?? "").trim()
    || [orgServed, type, notes].filter(Boolean).join(" — ");

  if (!orgId || !hours || !activityText) {
    return NextResponse.json({ error: "orgId, hours, and organization served required" }, { status: 400 });
  }
  if (!orgServed) {
    return NextResponse.json({ error: "organizationServed required" }, { status: 400 });
  }

  if (!(await isClubMember(supabase, user.id, orgId))) {
    return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }
  const editsRoster = (await loadCan(supabase, orgId))("edit_roster");

  // Members log their own hours; whoever edits the roster logs anyone's.
  let forMember = memberId || null;
  let forName = memberName || null;
  if (!editsRoster) {
    const { data: me } = await supabase
      .from("member_profiles").select("id, full_name").eq("org_id", orgId).eq("user_id", user.id).maybeSingle();
    if (!me) return NextResponse.json({ error: "Your member profile isn't set up yet" }, { status: 403 });
    if (forMember && forMember !== me.id) {
      return NextResponse.json({ error: "You can only log your own hours" }, { status: 403 });
    }
    forMember = me.id;
    forName = me.full_name;
  }

  const row: Record<string, unknown> = {
    org_id: orgId,
    member_id: forMember,
    member_name: forName,
    hours: Number(hours),
    activity: activityText,
    event_date: eventDate || null,
    verified: editsRoster,
    organization_served: orgServed,
    service_type: type || null,
  };

  let { data, error } = await supabase.from("club_service_hours").insert(row).select().single();

  if (error?.message?.includes("organization_served")) {
    const fallback = { ...row };
    delete fallback.organization_served;
    delete fallback.service_type;
    ({ data, error } = await supabase.from("club_service_hours").insert(fallback).select().single());
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { id, orgId, verified } = await request.json();
  if (!id || !orgId) return NextResponse.json({ error: "id and orgId required" }, { status: 400 });

  if (!(await isClubMember(supabase, user.id, orgId))) {
    return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }
  const denied = await requirePermission(supabase, orgId, "edit_roster");
  if (denied) return denied;

  const { data, error } = await supabase
    .from("club_service_hours")
    .update({ verified: Boolean(verified) })
    .eq("id", id)
    .eq("org_id", orgId)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

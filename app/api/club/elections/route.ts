import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/api-org-role";
import { getProductId } from "@/lib/org-product";

export async function GET(request: Request) {
  const orgId = new URL(request.url).searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { data: m } = await supabase
    .from("org_members")
    .select("organizations(type)")
    .eq("user_id", user.id)
    .eq("org_id", orgId)
    .single();

  if (!m || getProductId(String(((m.organizations as unknown) as Record<string, unknown>)?.type ?? "")) !== "club") {
    return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }

  const { data: elections, error } = await supabase
    .from("club_elections")
    .select("*")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ids = (elections ?? []).map((e) => e.id);
  let candidates: Array<Record<string, unknown>> = [];
  let totals: Array<{ election_id: string; candidate_id: string | null; votes: number }> = [];

  if (ids.length > 0) {
    const [cRes, vRes] = await Promise.all([
      supabase.from("club_election_candidates").select("*").in("election_id", ids),
      supabase.rpc("club_election_totals", { p_org_id: orgId }),
    ]);
    candidates = cRes.data ?? [];
    if (vRes.error) return NextResponse.json({ error: "Could not load the votes" }, { status: 500 });
    totals = vRes.data ?? [];
  }

  // Votes are private. While voting is open only the turnout is known, so a
  // candidate's count is null until the election closes.
  const isOpen = (e: { status: string; closes_at: string | null }) =>
    e.status === "open" && !(e.closes_at && new Date(e.closes_at) <= new Date());
  const votesFor = (candidateId: string) => Number(totals.find((t) => t.candidate_id === candidateId)?.votes ?? 0);

  const enriched = (elections ?? []).map((e) => ({
    ...e,
    candidates: candidates
      .filter((c) => c.election_id === e.id)
      .map((c) => ({ ...c, votes: isOpen(e) ? null : votesFor(String(c.id)) })),
    totalVotes: totals.filter((t) => t.election_id === e.id).reduce((sum, t) => sum + Number(t.votes), 0),
  }));

  const { data: myVotes } = await supabase
    .from("club_election_votes")
    .select("election_id, candidate_id")
    .eq("voter_user_id", user.id)
    .in("election_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);

  return NextResponse.json({
    elections: enriched.map((e) => ({
      ...e,
      myVoteCandidateId: myVotes?.find((v) => v.election_id === e.id)?.candidate_id ?? null,
    })),
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const body = await request.json();
  const { orgId, title, position, description, status } = body;

  const { data: m } = await supabase
    .from("org_members")
    .select("organizations(type)")
    .eq("user_id", user.id)
    .eq("org_id", orgId)
    .single();

  if (getProductId(String(((m?.organizations as unknown) as Record<string, unknown>)?.type ?? "")) !== "club") {
    return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }
  const denied = await requirePermission(supabase, orgId, "manage_org_settings");
  if (denied) return denied;

  const { data, error } = await supabase
    .from("club_elections")
    .insert({
      org_id: orgId,
      title,
      position,
      description: description || null,
      status: status ?? "open",
      opens_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { orgId, id, status } = await request.json();
  if (!orgId || !id || !status) {
    return NextResponse.json({ error: "orgId, id, and status required" }, { status: 400 });
  }

  const { data: m } = await supabase
    .from("org_members")
    .select("organizations(type)")
    .eq("user_id", user.id)
    .eq("org_id", orgId)
    .single();

  if (getProductId(String(((m?.organizations as unknown) as Record<string, unknown>)?.type ?? "")) !== "club") {
    return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }
  const denied = await requirePermission(supabase, orgId, "manage_org_settings");
  if (denied) return denied;

  const updates: Record<string, unknown> = { status };
  if (status === "closed") updates.closes_at = new Date().toISOString();
  if (status === "open") {
    updates.opens_at = new Date().toISOString();
    // Reopened: the old closing time would keep every vote out.
    updates.closes_at = null;
  }

  const { data, error } = await supabase
    .from("club_elections")
    .update(updates)
    .eq("id", id)
    .eq("org_id", orgId)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

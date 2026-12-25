import type { SupabaseClient } from "@supabase/supabase-js";
import { computeHealthScore } from "@/lib/health-score";
import { loadFinanceSnapshot } from "@/lib/metrics/finance";
import { createServiceClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paging";

export async function loadHealthScoreForOrg(
  supabase: SupabaseClient,
  orgId: string,
  userId?: string,
) {
  const { data: org } = await supabase.from("organizations").select("type").eq("id", orgId).single();
  if (!org) return { error: "We couldn't find that chapter, team or club." as const };

  // Officers get the same score whether or not they may open the recruits'
  // records, so the server counts those for them (statuses only).
  const { data: officer } = await supabase.rpc("is_org_officer", { p_org_id: orgId });
  const isOfficer = officer === true;
  const recruits = isOfficer ? await createServiceClient() : supabase;

  const [
    membersRes, paymentsRes, pnmRes, eventsRes, tasksRes, reimbsRes, budgetsRes, finance,
  ] = await Promise.all([
    supabase.from("member_profiles").select("membership_status, payment_status, attendance_rate, forms_completed, forms_required").eq("org_id", orgId).not("membership_status", "in", "(pending_invite,removed)"),
    fetchAllRows(() => supabase.from("payments").select("id, amount, paid_amount, status").eq("org_id", orgId)),
    fetchAllRows(() => recruits.from("pnm_leads").select("id, status").eq("org_id", orgId)),
    supabase.from("events").select("id").eq("org_id", orgId),
    fetchAllRows(() => supabase.from("tasks").select("id, status").eq("org_id", orgId)),
    fetchAllRows(() => supabase.from("reimbursements").select("id, status, created_at").eq("org_id", orgId)),
    supabase.from("budgets").select("*, budget_lines(*)").eq("org_id", orgId).is("archived_at", null).is("event_id", null),
    loadFinanceSnapshot(supabase, orgId),
  ]);

  const members = membersRes.data ?? [];
  const activeMemberCount = members.filter((m) =>
    ["active", "new_member"].includes(String(m.membership_status)),
  ).length;

  const rsvpsRes = await fetchAllRows(() =>
    supabase.from("event_rsvps").select("id, checked_in, event_id, events!inner(org_id)").eq("events.org_id", orgId));
  const rsvps = (rsvpsRes.data ?? []) as unknown as Array<{ checked_in: boolean; event_id: string }>;

  // A score from part of the records would look real and be saved as history.
  const failed = [paymentsRes, pnmRes, tasksRes, reimbsRes, rsvpsRes].find((r) => r.error)?.error;
  if (failed) {
    console.error("[health] score read failed", failed.message);
    return { error: "Could not load the health score" as const };
  }

  let waivers: Array<{ status: string; waiver_type: string; member_id: string }> | undefined;
  if (org.type === "club_sports") {
    const { data } = await fetchAllRows(() => supabase
      .from("sports_waivers")
      .select("id, status, waiver_type, member_id")
      .eq("org_id", orgId));
    waivers = (data ?? []) as typeof waivers;
  }

  const { breakdown, meta, composite, metricsUsed, metricsTotal } = computeHealthScore({
    members: members as Parameters<typeof computeHealthScore>[0]["members"],
    payments: (paymentsRes.data ?? []) as Parameters<typeof computeHealthScore>[0]["payments"],
    pnmLeads: (pnmRes.data ?? []) as Parameters<typeof computeHealthScore>[0]["pnmLeads"],
    events: (eventsRes.data ?? []) as Parameters<typeof computeHealthScore>[0]["events"],
    rsvps,
    tasks: (tasksRes.data ?? []) as Parameters<typeof computeHealthScore>[0]["tasks"],
    reimbursements: (reimbsRes.data ?? []) as Parameters<typeof computeHealthScore>[0]["reimbursements"],
    budgets: (budgetsRes.data ?? []) as Parameters<typeof computeHealthScore>[0]["budgets"],
    waivers,
    orgType: String(org.type),
    activeMemberCount,
    finance: finance.summary,
  });

  if (composite !== null && userId) {
    // Only the server writes the score history (migration 211), and only from
    // an officer's view: a member's reads are narrower, so their score would be
    // wrong. The snapshot is a convenience, so a failed write is logged and the
    // page still loads.
    if (isOfficer) {
      try {
        const service = await createServiceClient();
        const { error } = await service.from("org_health_scores").upsert({
          org_id: orgId,
          period: "current",
          computed_scores: breakdown,
          composite_score: composite,
          computed_at: new Date().toISOString(),
          updated_by: userId,
        }, { onConflict: "org_id,period" });
        if (error) console.error("[health] could not save the score snapshot", error.message);
      } catch (err) {
        console.error("[health] could not save the score snapshot", err);
      }
    }
  }

  return {
    finance: finance.summary,
    breakdown,
    meta,
    composite,
    metricsUsed,
    metricsTotal,
    activeMemberCount,
  };
}

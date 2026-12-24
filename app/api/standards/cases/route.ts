import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, orgRoute, uuid } from "@/lib/api/org-route";
import { logError } from "@/lib/api/errors";
import { notify } from "@/lib/notifications";

/** Standards cases, for people with standards access through their role or a seat. The database policies enforce it too. */
const STATUSES = ["open", "hearing_scheduled", "resolved", "appealed", "closed"] as const;
type Status = (typeof STATUSES)[number];
const DECIDED: readonly string[] = ["resolved", "closed"];

const text = (max: number) => z.string().trim().max(max);
/** A day ("2026-12-23") or a full date and time. An empty box means none. */
const when = z.string().max(40).refine((v) => v === "" || !Number.isNaN(Date.parse(v)), "Not a date").nullish();

export const GET = orgRoute({ permission: "view_standards", query: z.object({ org_id: uuid }) }, async ({ supabase, orgId }) => {
  const { data, error } = await supabase
    .from("standards_cases")
    .select("*")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return NextResponse.json(data ?? []);
});

export const POST = orgRoute(
  {
    permission: "manage_standards",
    body: z.object({
      orgId: uuid,
      respondentId: uuid.nullish(),
      respondentName: text(200).nullish(),
      caseType: z.enum(["attendance", "dues", "conduct", "other"]).default("conduct"),
      description: text(20_000).min(1),
      hearingDate: when,
      notes: text(20_000).nullish(),
      panelLevel: text(50).nullish(),
      panelMemberIds: z.array(uuid).max(50).default([]),
      incidentReportId: uuid.nullish(),
    }),
  },
  async ({ supabase, user, orgId, body }) => {
    if (body.respondentId) {
      const { data: member, error } = await supabase
        .from("member_profiles").select("id").eq("id", body.respondentId).eq("org_id", orgId).maybeSingle();
      if (error) throw error;
      if (!member) return jsonError("Choose someone on your roster.", 400);
    }

    const { data: caseRow, error } = await supabase
      .from("standards_cases")
      .insert({
        org_id: orgId,
        respondent_id: body.respondentId || null,
        respondent_name: body.respondentName || null,
        case_type: body.caseType,
        description: body.description,
        hearing_date: body.hearingDate || null,
        notes: body.notes || null,
        panel_level: body.panelLevel || null,
        panel_member_ids: body.panelMemberIds,
        incident_report_id: body.incidentReportId || null,
        status: "open",
      })
      .select()
      .single();
    if (error) throw error;

    // An incident referred to standards is marked as such.
    if (body.incidentReportId) {
      await supabase.from("incident_reports").update({ status: "referred" }).eq("id", body.incidentReportId).eq("org_id", orgId);
    }

    const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
    // The entry points to the case. It doesn't repeat who the case is about.
    await supabase.from("audit_logs").insert({
      org_id: orgId,
      actor_id: user.id,
      actor_name: profile?.full_name ?? user.email,
      action: "standards_case_created",
      resource_type: "standards_cases",
      resource_id: caseRow.id,
      metadata: { case_type: body.caseType },
    });

    return NextResponse.json(caseRow, { status: 201 });
  },
);

/** What the member is told when a case about them changes, or null. Undecided cases stay private. */
function memberUpdate(before: { status: string; appeal_notes: string | null; appealed_at: string | null }, after: Status): string | null {
  if (DECIDED.includes(after) && !DECIDED.includes(before.status)) {
    // After an appeal the decision is final, so this doesn't offer another one.
    if (before.appealed_at) return "Your appeal was reviewed. Open it to read the outcome.";
    return after === "resolved"
      ? "Your chapter recorded a decision about you. Read it, and appeal if you disagree."
      : "Your chapter recorded a decision about you.";
  }
  if (after === "open" && before.status !== "open" && before.appeal_notes) return "Your case was reopened after your appeal.";
  return null;
}

export const PATCH = orgRoute(
  {
    permission: "manage_standards",
    body: z.object({
      orgId: uuid,
      caseId: uuid,
      status: z.enum(STATUSES).optional(),
      sanctions: z.array(text(200).min(1)).max(50).optional(),
      restorativeActions: z.array(z.object({
        action: text(500).min(1),
        dueDate: z.string().max(40).optional(),
        completed: z.boolean().optional(),
      })).max(100).optional(),
      notes: text(20_000).nullish(),
      hearingDate: when,
      appealNotes: text(20_000).nullish(),
    }),
  },
  async ({ supabase, user, orgId, body }) => {
    const { data: before, error: readError } = await supabase
      .from("standards_cases")
      .select("id, status, respondent_id, resolved_at, appeal_notes, appealed_at")
      .eq("id", body.caseId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (readError) throw readError;
    if (!before) return jsonError("We couldn't find that case.", 404);

    let respondentUserId: string | null = null;
    if (before.respondent_id) {
      const { data: respondent, error } = await supabase
        .from("member_profiles").select("user_id").eq("id", before.respondent_id).eq("org_id", orgId).maybeSingle();
      if (error) throw error;
      respondentUserId = respondent?.user_id ?? null;
    }
    if (respondentUserId === user.id) return jsonError("This case is about you, so another officer has to handle it.", 403);

    const { status } = body;
    const now = new Date().toISOString();
    const updates: Record<string, unknown> = { updated_at: now };
    if (body.sanctions !== undefined) updates.sanctions = body.sanctions;
    if (body.restorativeActions !== undefined) updates.restorative_actions = body.restorativeActions;
    if (status !== undefined) {
      updates.status = status;
      // The date of the decision. Closing a decided case later doesn't move it.
      if (status === "resolved" || (status === "closed" && !before.resolved_at)) updates.resolved_at = now;
      if (status === "appealed") updates.appealed_at = now;
      // A reopened case gets a new decision, which can be appealed again.
      if (status === "open") updates.appealed_at = null;
    }
    if (body.notes !== undefined) updates.notes = body.notes;
    if (body.appealNotes !== undefined) updates.appeal_notes = body.appealNotes;
    if (body.hearingDate !== undefined) updates.hearing_date = body.hearingDate || null;

    let query = supabase.from("standards_cases").update(updates).eq("id", body.caseId).eq("org_id", orgId);
    // Two officers deciding at once: the second is refused, and the member hears once.
    if (status !== undefined) query = query.eq("status", before.status);
    const { data: updated, error } = await query.select().maybeSingle();
    if (error) throw error;
    if (!updated) return jsonError("Someone else just changed this case. Refresh and try again.", 409);

    await supabase.from("audit_logs").insert({
      org_id: orgId,
      actor_id: user.id,
      action: "standards_case_updated",
      resource_type: "standards_cases",
      resource_id: body.caseId,
      metadata: { fields: Object.keys(updates) },
    });

    const message = status && respondentUserId ? memberUpdate(before, status) : null;
    if (message && respondentUserId) {
      // The title shows on lock screens and in email, so it doesn't mention standards.
      // Email as well, because a suspended member doesn't see alerts in the app.
      const sent = await notify({
        orgId,
        to: { userIds: [respondentUserId] },
        includeSuspended: true,
        type: "standards_decision",
        title: "You have a private update from your chapter",
        body: message,
        link: "/standards/mine",
        channels: ["in_app", "push", "email"],
      });
      if (sent.error || sent.failed > 0) logError("standards.cases tell member", new Error(sent.error ?? "Some alerts were not sent"));
    }

    return NextResponse.json(updated);
  },
);

import { NextResponse } from "next/server";
import { z } from "zod";
import { orgRoute, uuid } from "@/lib/api/org-route";
import { auditActionLabel, auditAmount, type AuditEntry } from "@/lib/audit-log";

const PAGE_SIZE = 25;

/**
 * GET ?org_id=…&before=<created_at>&before_id=<id>: one page of the chapter's
 * activity log, newest first. The access rule on `audit_logs` leaves out
 * entries about records the caller may not see.
 */
export const GET = orgRoute(
  {
    permission: "manage_org_settings",
    query: z.object({
      org_id: uuid,
      before: z.iso.datetime({ offset: true }).optional(),
      before_id: uuid.optional(),
    }),
  },
  async ({ supabase, orgId, query }) => {
    let page = supabase
      .from("audit_logs")
      .select("id, action, actor_id, actor_name, metadata, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE + 1);
    if (query.before && query.before_id) {
      // The id settles entries written in the same moment, so none is skipped or repeated.
      page = page.or(`created_at.lt."${query.before}",and(created_at.eq."${query.before}",id.lt.${query.before_id})`);
    }
    const { data, error } = await page;
    if (error) throw error;

    const rows = (data ?? []).slice(0, PAGE_SIZE);
    const actorIds = [...new Set(rows.map((row) => row.actor_id).filter(Boolean))] as string[];
    const names = new Map<string, string>();
    if (actorIds.length > 0) {
      const { data: people, error: peopleError } = await supabase
        .from("member_profiles")
        .select("user_id, full_name")
        .eq("org_id", orgId)
        .in("user_id", actorIds);
      if (peopleError) throw peopleError;
      for (const person of people ?? []) names.set(String(person.user_id), String(person.full_name));
    }

    const entries: AuditEntry[] = rows.map((row) => ({
      id: String(row.id),
      label: auditActionLabel(String(row.action)),
      actor: row.actor_name ?? (row.actor_id ? names.get(String(row.actor_id)) ?? "Someone no longer on the roster" : null),
      amount: auditAmount(String(row.action), row.metadata),
      created_at: String(row.created_at),
    }));
    return NextResponse.json({ entries, more: (data ?? []).length > PAGE_SIZE });
  },
);

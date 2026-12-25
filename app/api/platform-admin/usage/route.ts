import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { fetchAllRows, PLATFORM_WIDE } from "@/lib/supabase/paging";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { logError } from "@/lib/api/errors";

export async function GET() {
  const supabase = await createClient();
  const auth = await requirePlatformAdmin(supabase);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const service = await createServiceClient();
  const since = new Date();
  since.setDate(since.getDate() - 30);
  const sinceIso = since.toISOString();

  const [
    orgsRes,
    smsLogsRes,
    paymentsRes,
    photosRes,
    reportsRes,
    suspendedOrgsRes,
  ] = await Promise.all([
    service.from("organizations").select("id, name, settings, type"),
    service
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .or("action.eq.sms_sent,action.eq.comms_sms_sent,action.ilike.%twilio%")
      .gte("created_at", sinceIso),
    fetchAllRows(() => service.from("payments").select("id, amount, paid_amount").eq("status", "paid"), PLATFORM_WIDE),
    service.from("photos").select("id", { count: "exact", head: true }),
    service
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("action", "greekmatch_report"),
    service.from("organizations").select("id, name, settings"),
  ]);

  if (paymentsRes.error) {
    logError("platform-admin: usage failed", paymentsRes.error);
    return NextResponse.json({ error: "Could not load the totals" }, { status: 500 });
  }

  const smsCount = smsLogsRes.count ?? 0;
  const paymentsVolume = (paymentsRes.data ?? []).reduce(
    (s, p) => s + Number(p.paid_amount ?? p.amount ?? 0),
    0,
  );

  const orgs = orgsRes.data ?? [];
  const suspended = (suspendedOrgsRes.data ?? []).filter((o) => {
    const s = o.settings as Record<string, unknown> | null;
    return Boolean(s?.platform_suspended);
  });

  const byOrgType: Record<string, number> = {};
  for (const o of orgs) {
    const t = String(o.type ?? "unknown");
    byOrgType[t] = (byOrgType[t] ?? 0) + 1;
  }

  return NextResponse.json({
    periodDays: 30,
    smsMessagesLast30Days: smsCount,
    paymentsVolumeAllTime: paymentsVolume,
    photoCount: photosRes.count ?? 0,
    greekmatchReports: reportsRes.count ?? 0,
    organizationsByType: byOrgType,
    suspendedOrganizations: suspended.map((o) => ({
      id: o.id,
      name: o.name,
    })),
  });
}

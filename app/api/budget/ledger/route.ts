import { NextResponse } from "next/server";
import { dbError } from "@/lib/api/errors";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paging";
import { requireAnyPermission } from "@/lib/api-org-role";
import { FINANCE_VIEWERS } from "@/lib/finance-access";
import { buildFinanceLedger, normalizePaymentsForLedger, PAYMENT_SELECT } from "@/lib/budget-sync";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const orgId = new URL(request.url).searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  const denied = await requireAnyPermission(supabase, orgId, FINANCE_VIEWERS);
  if (denied) return denied;

  const [paymentsRes, campaignsRes, reimbsRes] = await Promise.all([
    fetchAllRows(() => supabase.from("payments").select(PAYMENT_SELECT).eq("org_id", orgId)),
    supabase.from("philanthropy_campaigns").select("raised_amount").eq("org_id", orgId),
    fetchAllRows(() => supabase.from("reimbursements").select("id, amount, status, category").eq("org_id", orgId)),
  ]);

  const failed = paymentsRes.error ?? reimbsRes.error ?? campaignsRes.error;
  if (failed || !paymentsRes.data || !reimbsRes.data) {
    return dbError(failed, { where: "budget.ledger", fallback: "Couldn't load the money totals. Try again." });
  }

  const philanthropyRaised = (campaignsRes.data ?? []).reduce(
    (s, c) => s + Number(c.raised_amount ?? 0),
    0,
  );

  const ledger = buildFinanceLedger(
    normalizePaymentsForLedger(paymentsRes.data),
    reimbsRes.data,
    philanthropyRaised,
  );

  return NextResponse.json({
    ledger,
    sources: {
      payments: "/payments",
      reimbursements: "/reimbursements",
      housing: "/housing",
    },
  });
}

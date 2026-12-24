import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/api-org-role";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { paymentId, orgId, lateFee } = await request.json();
  if (!paymentId || !orgId) {
    return NextResponse.json({ error: "paymentId and orgId required" }, { status: 400 });
  }

  const denied = await requirePermission(supabase, orgId, "manage_payments");
  if (denied) return denied;

  const fee = Math.max(0, parseFloat(String(lateFee ?? 0)));
  const { data, error } = await supabase
    .from("payments")
    .update({ late_fee: fee })
    .eq("id", paymentId)
    .eq("org_id", orgId)
    .select("id, late_fee")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true, payment: data });
}

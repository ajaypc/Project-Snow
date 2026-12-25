import { NextResponse } from "next/server";
import { RECEIPT_VIEWERS } from "@/lib/receipt-access";
import { createPrivateFileLink, privateFilePath } from "@/lib/supabase/private-files";
import { createClient } from "@/lib/supabase/server";
import { requireAnyPermission } from "@/lib/api-org-role";

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const reimbursementId = searchParams.get("reimbursement_id");
  const orgId = searchParams.get("org_id");
  if (!reimbursementId || !orgId) {
    return NextResponse.json({ error: "reimbursement_id and org_id required" }, { status: 400 });
  }

  const { data: membership } = await supabase
    .from("org_members")
    .select("id")
    .eq("org_id", orgId)
    .eq("user_id", user.id)
    .neq("status", "removed")
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: "You aren't a member here." }, { status: 403 });
  }

  const { data: reimb, error: reimbErr } = await supabase
    .from("reimbursements")
    .select("id, org_id, receipt_url, submitted_by")
    .eq("id", reimbursementId)
    .eq("org_id", orgId)
    .maybeSingle();

  // The person who asked can always open their own receipt.
  if (!reimb || reimb.submitted_by !== user.id) {
    const denied = await requireAnyPermission(supabase, orgId, RECEIPT_VIEWERS);
    if (denied) return denied;
  }
  if (reimbErr || !reimb) {
    return NextResponse.json({ error: "We couldn't find that reimbursement." }, { status: 404 });
  }

  if (!reimb.receipt_url) {
    return NextResponse.json({ error: "No receipt uploaded" }, { status: 400 });
  }

  const stored = String(reimb.receipt_url);
  if (/^https?:/i.test(stored) && !privateFilePath("receipts", stored)) {
    return NextResponse.json({ url: stored, legacy: true });
  }

  const link = await createPrivateFileLink(supabase, {
    bucket: "receipts", stored, owner: { orgId: reimb.org_id }, canView: true, expiresInSeconds: 3600,
  });
  if (!link.ok) return NextResponse.json({ error: link.error }, { status: link.status });
  return NextResponse.json({ url: link.url, expiresIn: 3600 });
}

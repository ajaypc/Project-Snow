import { NextResponse } from "next/server";
import { lateFeeDue } from "@/lib/payment-checkout";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paging";
import { getMemberRole, requirePermission } from "@/lib/api-org-role";
import { triggerBudgetSyncForOrg } from "@/lib/budget-auto-sync";
import { isSupporter } from "@/lib/member-kinds";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { orgId, title, amount, category, dueDate, lateFee, recurring, recurringInterval, includeSupporters } = await request.json();
  if (!orgId || !title || amount == null) {
    return NextResponse.json({ error: "orgId, title, and amount required" }, { status: 400 });
  }

  const denied = await requirePermission(supabase, String(orgId), "manage_payments");
  if (denied) return denied;

  // Create payment item
  const { data: item, error: itemError } = await supabase.from("payment_items").insert({
    org_id: orgId,
    title,
    amount: parseFloat(amount),
    category: category ?? "dues",
    due_date: dueDate || null,
    recurring: Boolean(recurring),
    include_supporters: includeSupporters === true,
    recurring_interval: recurring ? (recurringInterval ?? 'semesterly') : null,
    // The first cycle is billed right here, so the cron job must not bill it again.
    last_recurring_at: recurring ? new Date().toISOString() : null,
  }).select().single();

  if (itemError) return NextResponse.json({ error: itemError.message }, { status: 500 });

  // Every active member. Advisors, alumni, parents and campus staff only when asked for.
  const { data: people } = await supabase
    .from("member_profiles")
    .select("id, role")
    .eq("org_id", orgId)
    .in("membership_status", ["active", "new_member"]);
  const members = (people ?? []).filter((m) => includeSupporters === true || !isSupporter(m.role));

  if (members.length > 0) {
    const rows = members.map((m) => ({
      org_id: orgId,
      member_id: m.id,
      payment_item_id: item.id,
      amount: parseFloat(amount),
      paid_amount: 0,
      status: "pending",
      due_date: dueDate || null,
      late_fee: Math.max(0, parseFloat(String(lateFee ?? 0))),
    }));

    const { error: insertError } = await supabase.from("payments").insert(rows);
    if (insertError) return NextResponse.json({ error: insertError.message }, { status: 500 });
  }

  await supabase.from("audit_logs").insert({
    org_id: orgId,
    actor_id: user.id,
    action: "charge_created",
    resource_type: "payment_items",
    resource_id: item.id,
    metadata: { title, amount, category, members_charged: members.length },
  });

  void triggerBudgetSyncForOrg(orgId, user.id);

  return NextResponse.json({ success: true, item, membersCharged: members.length }, { status: 201 });
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  const role = await getMemberRole(supabase, user.id, orgId);
  if (!role) return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });

  const { data, error } = await fetchAllRows(() => supabase
    // The view, not the table: advisors, coaches and captains may see what
    // everyone owes, without the parent link, notes and receipts (migration 097).
    .from("payment_charges")
    .select("*, payment_items(title, category, event_id), member_profiles(full_name, email, profile_photo_url)")
    .eq("org_id", orgId));

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Earliest due first; charges with no due date last.
  data.sort((a, b) => String(a.due_date ?? "9999").localeCompare(String(b.due_date ?? "9999")));

  // Same rule as Checkout (lib/payment-checkout): the list shows the late
  // fee only when it would actually be charged.
  const sanitized = data.map((row) => (lateFeeDue(row) > 0 ? row : { ...row, late_fee: 0 }));

  return NextResponse.json(sanitized);
}

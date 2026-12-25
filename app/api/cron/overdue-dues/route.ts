import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows, inBatches, PLATFORM_WIDE } from "@/lib/supabase/paging";
import { pacificToday } from "@/lib/payment-checkout";
import { dispatchPushForNotification } from "@/lib/push-notifications";
import { logError } from "@/lib/api/errors";

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service credentials missing");
  return createClient(url, key);
}

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });
  }

  const supabase = getServiceClient();
  // Same calendar the late fee uses, so a charge is never marked overdue
  // while it is still the due date on the west coast.
  const today = pacificToday();

  const { data: toMark, error: fetchErr } = await fetchAllRows(() => supabase
    .from("payments")
    .select("id, member_profiles(user_id)")
    .in("status", ["pending", "partial"])
    .lt("due_date", today)
    .not("due_date", "is", null), PLATFORM_WIDE);

  if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 500 });

  // In batches: a few hundred ids at once is refused. Whatever a failed batch
  // leaves behind is still pending, so the next run picks it up. A charge paid
  // since the read above is not in `marked`, so it is neither changed nor announced.
  const marked = new Set<string>();
  let failedBatches = 0;
  for (const batch of inBatches(toMark.map((p) => String(p.id)))) {
    const { data, error } = await supabase
      .from("payments")
      .update({ status: "overdue" })
      .in("id", batch)
      .in("status", ["pending", "partial"])
      .select("id");
    if (error) {
      logError("cron:overdue-dues", error);
      failedBatches += 1;
    }
    for (const row of data ?? []) marked.add(String(row.id));
  }

  // The database already adds an in-app alert for each charge that becomes
  // overdue (trg_notify_payment_overdue), so only the push is sent here, once
  // per person however many charges they have.
  const people = new Set<string>();
  for (const payment of toMark) {
    const profile = payment.member_profiles as unknown as { user_id?: string } | null;
    if (profile?.user_id && marked.has(String(payment.id))) people.add(profile.user_id);
  }
  for (const userId of people) {
    await dispatchPushForNotification(supabase, { userId, title: "Payment overdue", type: "payment_reminder", link: "/payments" });
  }

  return NextResponse.json({
    markedOverdue: marked.size,
    notified: people.size,
    at: new Date().toISOString(),
    ...(failedBatches ? { error: "Some charges could not be marked overdue; the next run retries them" } : {}),
  }, { status: failedBatches ? 500 : 200 });
}

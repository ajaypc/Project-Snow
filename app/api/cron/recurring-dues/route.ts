import { NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows, PLATFORM_WIDE } from "@/lib/supabase/paging";
import { logError } from "@/lib/api/errors";
import { isSupporter } from "@/lib/member-kinds";

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service credentials missing");
  return createClient(url, key);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Minimum days between two billing cycles of a recurring charge. */
const INTERVAL_DAYS: Record<string, number> = {
  weekly: 7,
  monthly: 30,
  semesterly: 120,
  annually: 365,
};

function isCycleDue(interval: string | null, lastBilledIso: string | null, now = new Date()): boolean {
  // No baseline at all: never bill blind.
  if (!lastBilledIso) return false;
  const days = INTERVAL_DAYS[interval ?? "semesterly"] ?? INTERVAL_DAYS.semesterly;
  return now.getTime() - new Date(lastBilledIso).getTime() >= days * DAY_MS;
}

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });
  }

  const supabase = getServiceClient();
  const { data: items, error } = await fetchAllRows(() => supabase
    .from("payment_items")
    .select("id, org_id, title, amount, category, due_date, recurring_interval, last_recurring_at, created_at, include_supporters")
    .eq("recurring", true), PLATFORM_WIDE);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let generated = 0;

  for (const item of items) {
    // Items created before last_recurring_at was recorded were first billed
    // when they were created, so that is their baseline.
    const lastBilled = item.last_recurring_at ?? item.created_at ?? null;
    if (!isCycleDue(item.recurring_interval, lastBilled)) continue;

    // Claim the cycle before inserting charges: if two runs overlap, only the
    // one whose update matches the previous value bills.
    const claimedAt = new Date().toISOString();
    let claim = supabase.from("payment_items").update({ last_recurring_at: claimedAt }).eq("id", item.id);
    claim = item.last_recurring_at
      ? claim.eq("last_recurring_at", item.last_recurring_at)
      : claim.is("last_recurring_at", null);
    const { data: claimed } = await claim.select("id");
    if (!claimed?.length) continue;

    // Give the cycle back so the next run retries it.
    const giveBack = () => supabase
      .from("payment_items")
      .update({ last_recurring_at: item.last_recurring_at })
      .eq("id", item.id)
      .eq("last_recurring_at", claimedAt);

    const { data: people, error: membersError } = await fetchAllRows(() => supabase
      .from("member_profiles")
      .select("id, role")
      .eq("org_id", item.org_id)
      .in("membership_status", ["active", "new_member"]));
    if (membersError) {
      await giveBack();
      logError(`cron:recurring-dues ${item.id}`, membersError);
      continue;
    }

    const members = people.filter((m) => item.include_supporters !== false || !isSupporter(m.role));
    if (!members.length) continue;

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 30);

    const rows = members.map((m) => ({
      org_id: item.org_id,
      member_id: m.id,
      payment_item_id: item.id,
      amount: Number(item.amount),
      paid_amount: 0,
      status: "pending" as const,
      due_date: dueDate.toISOString().slice(0, 10),
    }));

    const { error: insertErr } = await supabase.from("payments").insert(rows);
    if (insertErr) {
      await giveBack();
      logError(`cron:recurring-dues ${item.id}`, insertErr);
      continue;
    }

    generated += rows.length;
  }

  return NextResponse.json({
    generated,
    itemsProcessed: items.length,
    at: new Date().toISOString(),
  });
}

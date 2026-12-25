import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { fetchAllIn, fetchAllRows } from "@/lib/supabase/paging";
import { createNotification } from "@/lib/notifications";
import { sendBulkEmail, textToHtml } from "@/lib/email";
import { sendSms } from "@/lib/twilio";
import { getOrgSmsDisplayName } from "@/lib/sms-branding";
import { personalizeReminderMessage } from "@/lib/reminder-personalize";
import { logError } from "@/lib/api/errors";

type PaymentRow = {
  id: string;
  amount: number;
  paid_amount: number;
  status: string;
  member_id: string;
  due_date?: string | null;
  member_profiles: { full_name?: string; email?: string } | null;
};

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const {
    orgId,
    paymentIds,
    body: customBody,
    audience = "all_unpaid",
    memberId,
    memberIds,
    memberMessages,
    sendVia = "both",
    includeHardship = true,
    includePaymentPlans = true,
  } = await request.json();

  if (!orgId) return NextResponse.json({ error: "orgId required" }, { status: 400 });

  const defaultBody = customBody?.trim()
    || "Hi [First Name], this is a reminder that your dues of $[Amount] are due on [Date]. Please sign in to TouseOS to make a payment.";

  // A list that didn't load would skip people, or remind people who asked not to be.
  const cannotLoad = (error: { message: string }) => {
    logError("payments: reminder read failed", error);
    return NextResponse.json({ error: "Couldn't load the dues list, so nobody was reminded. Try again." }, { status: 500 });
  };

  const charges = () => supabase
    .from("payments")
    .select("id, amount, paid_amount, status, member_id, due_date, member_profiles(full_name, email)")
    .eq("org_id", orgId);
  const wanted = () => {
    if (audience === "all_members") return charges().in("status", ["pending", "overdue", "partial", "paid"]);
    if (audience === "overdue_only") return charges().eq("status", "overdue");
    return charges().in("status", ["pending", "overdue", "partial"]);
  };
  const { data: payments, error: paymentsError } = paymentIds?.length
    ? await fetchAllIn(paymentIds as string[], (ids) => charges().in("id", ids))
    : await fetchAllRows(wanted);
  if (paymentsError) return cannotLoad(paymentsError);
  let filtered = payments as unknown as PaymentRow[];

  if (audience === "individual" && memberId) {
    filtered = filtered.filter((p) => p.member_id === memberId);
  } else if (audience === "individual" && Array.isArray(memberIds) && memberIds.length > 0) {
    filtered = filtered.filter((p) => memberIds.includes(p.member_id));
  }

  if (!includeHardship) {
    const { data: hardshipMembers, error } = await fetchAllRows(() => supabase
      .from("hardship_requests")
      .select("id, member_id")
      .eq("org_id", orgId)
      .eq("status", "approved"));
    if (error) return cannotLoad(error);
    const hardshipIds = new Set(hardshipMembers.map((h) => h.member_id));
    filtered = filtered.filter((p) => !hardshipIds.has(p.member_id));
  }

  if (!includePaymentPlans) {
    const { data: plans, error } = await fetchAllRows(() => supabase
      .from("payment_plans")
      .select("id, payments!inner(member_id)")
      .eq("payments.org_id", orgId)
      .in("payments.status", ["pending", "overdue", "partial"]));
    if (error) return cannotLoad(error);
    const planMemberIds = new Set((plans as unknown as Array<{ payments: { member_id: string } }>).map((plan) => plan.payments.member_id));
    filtered = filtered.filter((p) => !planMemberIds.has(p.member_id));
  }

  if (audience === "all_unpaid" || audience === "unpaid_only") {
    filtered = filtered.filter((p) => ["pending", "overdue", "partial"].includes(p.status));
  }

  const reminded = filtered.length;
  const overrides = (memberMessages ?? {}) as Record<string, string>;

  await supabase.from("audit_logs").insert({
    org_id: orgId,
    actor_id: user.id,
    action: "payment_reminders_sent",
    resource_type: "payments",
    metadata: {
      count: reminded,
      audience,
      payment_ids: filtered.map((p) => p.id),
      send_via: sendVia,
    },
  });

  const serviceSupabase = await createServiceClient();
  let pushSent = 0;
  let emailsSent = 0;
  let smsSent = 0;
  const sendInApp = sendVia === "in_app" || sendVia === "both" || sendVia === "all";
  const sendEmail = sendVia === "email" || sendVia === "both" || sendVia === "all";
  const sendText = sendVia === "sms" || sendVia === "all";
  const orgName = sendText ? await getOrgSmsDisplayName(supabase, orgId) : undefined;

  // Phone numbers are private (migration 218), so they are read with the
  // server's own key, limited to this chapter and to the people whose charges
  // the caller could already see.
  const phoneByMemberId = new Map<string, string>();
  if (sendText && filtered.length > 0) {
    const { data: phoneRows, error: phoneError } = await fetchAllIn(filtered.map((p) => p.member_id).filter(Boolean), (ids) => serviceSupabase
      .from("member_profiles")
      .select("id, phone")
      .eq("org_id", orgId)
      .in("id", ids));
    if (phoneError) logError("payments: phone numbers not read", phoneError);
    for (const row of (phoneRows ?? []) as Array<{ id: string; phone: string | null }>) {
      if (row.phone?.trim()) phoneByMemberId.set(row.id, row.phone.trim());
    }
  }

  for (const p of filtered) {
    const mp = p.member_profiles;
    if (!mp?.full_name) continue;

    const template = overrides[p.member_id]?.trim() || defaultBody;
    const messageBody = personalizeReminderMessage(template, { full_name: mp.full_name }, p);

    if (sendInApp && mp.email) {
      const { data: profile } = await supabase
        .from("member_profiles")
        .select("user_id")
        .eq("org_id", orgId)
        .eq("email", mp.email)
        .maybeSingle();
      if (profile?.user_id) {
        const { error } = await createNotification(serviceSupabase, {
          userId: profile.user_id,
          orgId,
          type: "payment_reminder",
          title: "Payment reminder",
          body: messageBody,
          link: "/payments",
        });
        if (!error) pushSent++;
      }
    }

    if (sendEmail && mp.email) {
      const result = await sendBulkEmail({
        to: [mp.email],
        subject: "Payment reminder from your chapter",
        html: textToHtml(messageBody),
      });
      emailsSent += result.sent;
    }

    const phone = phoneByMemberId.get(p.member_id);
    if (sendText && phone) {
      const sms = await sendSms(phone, messageBody, { orgName, orgId: orgId });
      if (sms.sid) smsSent++;
    }
  }

  const parts: string[] = [];
  if (pushSent) parts.push(`${pushSent} in-app`);
  if (emailsSent) parts.push(`${emailsSent} email`);
  if (smsSent) parts.push(`${smsSent} text`);

  return NextResponse.json({
    reminded,
    pushSent,
    emailsSent,
    smsSent,
    message: reminded > 0
      ? `Sent ${reminded} reminder${reminded > 1 ? "s" : ""}${parts.length ? ` (${parts.join(", ")})` : ""}.`
      : "No outstanding payments to remind.",
  });
}

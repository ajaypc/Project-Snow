import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import {
  createConnectOnboardingLink,
  createExpressConnectAccount,
  getConnectAccountStatus,
  isStripeConnectEnabled,
} from "@/lib/stripe-connect";
import { canManageStripeConnect } from "@/lib/finance-access";
import { platformFeePercent } from "@/lib/platform-fee";
import { dbError, logError } from "@/lib/api/errors";

async function assertOfficer(orgId: string, userId: string) {
  const supabase = await createClient();
  const { data: m } = await supabase
    .from("org_members")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .neq("status", "removed")
    .maybeSingle();
  return Boolean(m && canManageStripeConnect(String(m.role)));
}

/**
 * GET ?org_id=…: whether this chapter takes card payments. Every member may
 * ask, because the Pay button depends on it. Account details are only for the
 * people who manage the Stripe account.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const orgId = new URL(request.url).searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  // Only a member can read the chapter's row.
  const { data: org, error } = await supabase
    .from("organizations")
    .select("stripe_account_id")
    .eq("id", orgId)
    .maybeSingle();
  if (error) return dbError(error, { where: "stripe.connect status" });
  if (!org) return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });

  const enabled = isStripeConnectEnabled();
  if (!enabled || !org.stripe_account_id) {
    return NextResponse.json({ enabled, connected: false, chargesEnabled: false, detailsSubmitted: false });
  }

  try {
    const status = await getConnectAccountStatus(org.stripe_account_id);
    if (!(await assertOfficer(orgId, user.id))) {
      return NextResponse.json({ enabled, connected: true, chargesEnabled: status.chargesEnabled });
    }
    return NextResponse.json({
      enabled: true,
      connected: true,
      accountId: status.id,
      chargesEnabled: status.chargesEnabled,
      payoutsEnabled: status.payoutsEnabled,
      detailsSubmitted: status.detailsSubmitted,
      requirementsDue: status.requirements,
      platformFeePercent: platformFeePercent(),
    });
  } catch (e) {
    logError("stripe.connect status", e);
    return NextResponse.json({ error: "Couldn't reach Stripe. Try again." }, { status: 502 });
  }
}

export async function POST(request: Request) {
  if (!isStripeConnectEnabled()) {
    return NextResponse.json({ error: "Card payments aren't available yet." }, { status: 503 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { orgId } = await request.json();
  if (!orgId) return NextResponse.json({ error: "orgId required" }, { status: 400 });

  if (!(await assertOfficer(orgId, user.id))) {
    return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });
  }

  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, stripe_account_id, contact_email")
    .eq("id", orgId)
    .single();

  if (!org) return NextResponse.json({ error: "We couldn't find that chapter, team or club." }, { status: 404 });

  let accountId = org.stripe_account_id as string | null;

  if (!accountId) {
    const account = await createExpressConnectAccount(
      org.contact_email ?? user.email ?? `org-${orgId}@touseos.local`,
    );
    accountId = account.id;
    // stripe_account_id is protected from user sessions by a database trigger;
    // the caller's role was verified by assertOfficer above.
    const service = await createServiceClient();
    const { error } = await service
      .from("organizations")
      .update({ stripe_account_id: accountId })
      .eq("id", orgId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await supabase.from("audit_logs").insert({
      org_id: orgId,
      actor_id: user.id,
      action: "stripe_connect_account_created",
      resource_type: "organizations",
      resource_id: orgId,
      metadata: { stripe_account_id: accountId },
    });
  }

  const url = await createConnectOnboardingLink({ accountId, orgId });

  return NextResponse.json({ url, accountId });
}

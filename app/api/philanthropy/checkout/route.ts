import { NextResponse } from "next/server";
import { createPhilanthropyCheckout } from "@/lib/stripe";
import { requireChapterStripeForCheckout } from "@/lib/stripe-connect-guard";
import { createServiceClient } from "@/lib/supabase/server";
import { isStripeConfigured } from "@/lib/integrations";
import { limitPublicRequest } from "@/lib/rate-limit";
import { loadOrgTimeZone } from "@/lib/org-time-zone";
import { findOpenCampaign } from "@/lib/open-campaign";
import { campaignStatus } from "@/lib/status";

export async function POST(request: Request) {
  const limited = limitPublicRequest(request, "donate-checkout", { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  if (!isStripeConfigured()) {
    return NextResponse.json({ error: "Card payments aren't set up yet." }, { status: 503 });
  }

  const supabase = await createServiceClient();
  const body = await request.json();
  const { campaignId, amount, donorName, donorEmail, message, isAnonymous } = body;

  if (!campaignId || !Number.isFinite(Number(amount)) || Number(amount) < 1 || Number(amount) > 100_000) {
    return NextResponse.json({ error: "campaignId and an amount between $1 and $100,000 required" }, { status: 400 });
  }

  const { data: campaign } = await supabase
    .from("philanthropy_campaigns")
    .select("id, org_id, title, is_active, public_page_slug, start_date, end_date")
    .eq("id", campaignId)
    .single();

  if (!campaign?.is_active || !campaign.public_page_slug) {
    return NextResponse.json({ error: "Campaign not found or inactive" }, { status: 404 });
  }

  // The page hides the form outside these dates, but it may have been open since before.
  const timeZone = await loadOrgTimeZone(supabase, campaign.org_id);
  const status = campaignStatus(campaign, timeZone);
  if (status !== "active") {
    return NextResponse.json({
      error: status === "ended" ? "This campaign has ended, so it can't take donations." : "This campaign hasn't started yet.",
      code: `campaign_${status}`,
      openCampaign: await findOpenCampaign(supabase, campaign.org_id, campaign.id, timeZone),
    }, { status: 409 });
  }

  try {
    const connect = await requireChapterStripeForCheckout(supabase, campaign.org_id);
    if (!connect.ok) {
      return NextResponse.json({ error: connect.error, code: "stripe_connect_required" }, { status: 403 });
    }

    const session = await createPhilanthropyCheckout({
      campaignId: campaign.id,
      orgId: campaign.org_id,
      campaignTitle: campaign.title,
      amount: Number(amount),
      slug: campaign.public_page_slug,
      donorName,
      donorEmail,
      message,
      isAnonymous: Boolean(isAnonymous),
      connectedAccountId: connect.accountId,
    });

    if (!session.url) {
      return NextResponse.json({ error: "Couldn't open the payment page. Try again." }, { status: 500 });
    }

    return NextResponse.json({ url: session.url });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Couldn't open the payment page. Try again.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

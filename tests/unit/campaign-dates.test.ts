/** Card donations are taken only between a campaign's dates, in the chapter's time zone. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

const ORG = "11111111-1111-4111-8111-111111111111";
let db: FakeDb;
const checkout = vi.fn(async () => ({ url: "https://pay.test/session" }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));
vi.mock("@/lib/stripe", () => ({ createPhilanthropyCheckout: checkout }));
vi.mock("@/lib/stripe-connect-guard", () => ({ requireChapterStripeForCheckout: async () => ({ ok: true, accountId: "acct_test" }) }));
vi.mock("@/lib/integrations", () => ({ isStripeConfigured: () => true }));
vi.mock("@/lib/rate-limit", () => ({ limitPublicRequest: () => null }));

const campaign = (id: string, dates: Record<string, unknown> = {}) =>
  ({ id, org_id: ORG, title: `Campaign ${id}`, is_active: true, public_page_slug: `slug-${id}`, start_date: null, end_date: null, ...dates });

async function donate(campaignId: string) {
  const { POST } = await import("@/app/api/philanthropy/checkout/route");
  const res = await POST(new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ campaignId, amount: 25 }) }));
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-08T05:30:00Z"), toFake: ["Date"] }); // Dec 7, 11:30pm Chicago; Dec 8 in New York
  checkout.mockClear();
  db = createFakeDb();
  db.tables.organizations = [{ id: ORG, timezone: "America/Chicago" }];
});
afterEach(() => { vi.useRealTimers(); });

describe("card donations and campaign dates", () => {
  it("takes a donation up to the end of the last day", async () => {
    db.tables.philanthropy_campaigns = [campaign("a", { start_date: "2026-12-01", end_date: "2026-12-07" })];
    expect(await donate("a")).toEqual({ status: 200, body: { url: "https://pay.test/session" } });
  });

  it("uses the chapter's time zone to decide when that is", async () => {
    db.tables.organizations = [{ id: ORG, timezone: "America/New_York" }];
    db.tables.philanthropy_campaigns = [campaign("a", { end_date: "2026-12-07" })];
    expect((await donate("a")).status).toBe(409);
  });

  it("refuses after the end date and names the open campaign that ends soonest", async () => {
    db.tables.philanthropy_campaigns = [
      campaign("a", { end_date: "2026-12-06" }),
      campaign("no-end"),
      campaign("later", { end_date: "2027-03-01" }),
      campaign("soon", { end_date: "2026-12-20" }),
      campaign("also-ended", { end_date: "2026-12-01" }),
      campaign("not-started", { start_date: "2027-01-01", end_date: "2027-01-02" }),
      campaign("closed-early", { end_date: "2026-12-09", is_active: false }),
      campaign("no-page", { end_date: "2026-12-09", public_page_slug: null }),
      campaign("other-chapter", { end_date: "2026-12-09", org_id: "other" }),
    ];
    const { status, body } = await donate("a");
    expect(status).toBe(409);
    expect(body).toMatchObject({ code: "campaign_ended", openCampaign: { title: "Campaign soon", slug: "slug-soon" } });
    expect(checkout).not.toHaveBeenCalled();
  });

  it("refuses before the start date, with no suggestion when nothing is open", async () => {
    db.tables.philanthropy_campaigns = [campaign("a", { start_date: "2026-12-10" })];
    expect((await donate("a")).body).toMatchObject({ code: "campaign_scheduled", openCampaign: null });
    expect(checkout).not.toHaveBeenCalled();
  });
});

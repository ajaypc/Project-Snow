/** The fee a page states is the fee that is charged, whatever the setting is. */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Landing } from "@/components/marketing/landing";
import { createPhilanthropyCheckout } from "@/lib/stripe";

const create = vi.hoisted(() => vi.fn());
vi.mock("stripe", () => ({ default: class { checkout = { sessions: { create } }; } }));
vi.mock("@/lib/platform-secrets", () => ({ getPlatformSecretSync: () => "test-key" }));

const SETTING = "PLATFORM_STRIPE_APPLICATION_FEE_PERCENT";
afterEach(() => vi.unstubAllEnvs());

/** What TouseOS takes from a $200 card donation, in cents. */
async function feeCharged(): Promise<number | undefined> {
  create.mockReset().mockResolvedValue({ url: "https://pay.test" });
  await createPhilanthropyCheckout({
    campaignId: "c1", orgId: "o1", campaignTitle: "Drive", amount: 200, slug: "drive", connectedAccountId: "acct_test",
  });
  return create.mock.calls[0][0].payment_intent_data.application_fee_amount;
}

describe("platform fee", () => {
  it.each([
    ["not set", "", "plus a 0.25% platform fee.", 50],
    ["changed", "1.5", "plus a 1.5% platform fee.", 300],
    ["not a number", "abc", "plus a 0.25% platform fee.", 50],
    ["below zero", "-1", "plus a 0.25% platform fee.", 50],
  ])("%s: the landing page states what is charged", async (_name, value, text, cents) => {
    vi.stubEnv(SETTING, value);
    expect(renderToStaticMarkup(<Landing />)).toContain(text);
    expect(await feeCharged()).toBe(cents);
  });

  it("no fee: none is charged and the landing page doesn't mention one", async () => {
    vi.stubEnv(SETTING, "0");
    const page = renderToStaticMarkup(<Landing />);
    expect(page).toContain("processing fee. Cash and checks");
    expect(page).not.toContain("platform fee");
    expect(await feeCharged()).toBeUndefined();
  });

  it("no page has the percentage typed in", () => {
    for (const file of ["components/marketing/landing.tsx", "components/settings/stripe-connect-panel.tsx"]) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/\d%\s*platform fee/);
    }
  });
});

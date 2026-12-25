/**
 * Whether members get a Pay button. Every member has to be able to ask, or
 * the app tells them that card payments are off when they are on.
 */
import { beforeEach, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

let db: FakeDb;
let enabled = true;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));
const account = {
  id: "acct_1", chargesEnabled: true, payoutsEnabled: true, detailsSubmitted: true, requirements: ["external_account"],
};
vi.mock("@/lib/stripe-connect", () => ({
  isStripeConnectEnabled: () => enabled,
  getConnectAccountStatus: async () => account,
}));

import { GET } from "@/app/api/stripe/connect/route";

const ORG = "11111111-1111-4111-8111-111111111111";
const ask = async () => {
  const res = await GET(new Request(`http://localhost/api/stripe/connect?org_id=${ORG}`));
  return { status: res.status, body: await res.json() };
};
const signInAs = (role: string) => { db.tables.org_members = [{ org_id: ORG, user_id: "u1", role, status: "active" }]; };

beforeEach(() => {
  enabled = true;
  db = createFakeDb();
  db.tables.organizations = [{ id: ORG, stripe_account_id: "acct_1" }];
});

it("tells a member that card payments are on, and nothing about the account", async () => {
  signInAs("general_member");
  expect(await ask()).toEqual({ status: 200, body: { enabled: true, connected: true, chargesEnabled: true } });
});

it("gives the treasurer the account details", async () => {
  signInAs("treasurer");
  expect((await ask()).body).toMatchObject({ accountId: "acct_1", chargesEnabled: true, requirementsDue: ["external_account"] });
});

it("says card payments are off when no account is connected or the server has no key", async () => {
  signInAs("general_member");
  db.tables.organizations = [{ id: ORG, stripe_account_id: null }];
  expect(await ask()).toMatchObject({ status: 200, body: { connected: false, chargesEnabled: false } });
  enabled = false;
  expect(await ask()).toMatchObject({ status: 200, body: { enabled: false, chargesEnabled: false } });
});

it("refuses someone who can't read the chapter", async () => {
  db.tables.organizations = [];
  expect((await ask()).status).toBe(403);
});

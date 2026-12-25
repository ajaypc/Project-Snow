/** Dues go to members once: not to parents, alumni, advisors or campus staff, and not twice from the finance setup. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => fakeClient(db, "service") }));
vi.mock("@/lib/cron-auth", () => ({ isAuthorizedCronRequest: () => true }));
vi.mock("@/lib/budget-auto-sync", () => ({ triggerBudgetSyncForOrg: async () => {} }));

import { POST as charge } from "@/app/api/payments/route";
import { POST as launch } from "@/app/api/finance/dues/launch-semester/route";
import { POST as setup } from "@/app/api/finance/setup/route";
import { GET as repeatJob } from "@/app/api/cron/recurring-dues/route";
import { isPlayer, isSupporter } from "@/lib/member-kinds";
import { membersOwing } from "@/lib/dues-owing";
import { memberBalance } from "@/lib/member-home";
import { computeTravelReadiness } from "@/lib/sports-travel-readiness";
import { computeHealthScore, type HealthScoreInput } from "@/lib/health-score";

const ORG = "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a10";
const people = { m1: "president", m2: "general_member", m3: "parent", m4: "alumni", m5: "advisor", m6: "campus_rec_admin", m7: "university_admin" };
type Post = (r: Request) => Promise<Response>;
const post = (route: Post, body: object) => route(new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ orgId: ORG, ...body }) }));
const charged = () => (db.tables.payments ?? []).map((p) => p.member_id).sort();

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://db.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test";
  db = createFakeDb();
  db.tables = {
    organizations: [{ id: ORG, name: "Chapter", settings: {} }],
    org_members: [{ id: "om1", org_id: ORG, user_id: "u1", role: "president", status: "active" }],
    member_profiles: Object.entries(people).map(([id, role]) => ({ id, org_id: ORG, role, membership_status: "active", user_id: id === "m1" ? "u1" : null })),
    payments: [], payment_items: [], finance_org_settings: [], audit_logs: [],
  };
});

describe("who a charge goes to", () => {
  it("only members, by default", async () => {
    const res = await post(charge, { title: "Spring dues", amount: "450" });
    expect(await res.json()).toMatchObject({ membersCharged: 2 });
    expect(charged()).toEqual(["m1", "m2"]);
  });
  it("everyone, when the treasurer asks for it", async () => {
    await post(charge, { title: "Family weekend", amount: "20", includeSupporters: true });
    expect(charged()).toEqual(Object.keys(people));
  });
  it("semester dues go to members only", async () => {
    await post(launch, { title: "Spring dues", amount: 450 });
    expect(charged()).toEqual(["m1", "m2"]);
  });
  it.each([[false, 2], [true, 7], [undefined, 7]])("a repeating charge remembers the choice (%s)", async (include, count) => {
    db.tables.payment_items = [{ id: "i1", org_id: ORG, title: "Dues", amount: 10, recurring: true, recurring_interval: "monthly", last_recurring_at: "2020-01-01T00:00:00Z", created_at: "2020-01-01T00:00:00Z", ...(include === undefined ? {} : { include_supporters: include }) }];
    await repeatJob(new Request("https://t.test/api"));
    expect(charged()).toHaveLength(count as number);
  });
});

it("saving the finance setup charges nobody: the wizard asks, then launches the dues once", async () => {
  const res = await post(setup, { setupPath: "stripe", semesterDuesAmount: 450, semesterLabel: "Spring", complete: true, importRoster: true });
  expect(res.status).toBe(200);
  expect(charged()).toEqual([]);
});

it("a coach is a member of the group but not a player", () => {
  expect(isSupporter("coach")).toBe(false);
  expect(isPlayer("coach")).toBe(false);
  expect(isPlayer("captain")).toBe(true);
  expect(isPlayer("parent")).toBe(false);
});

describe("health score", () => {
  const empty: HealthScoreInput = {
    members: [{ membership_status: "active", payment_status: "current", attendance_rate: 100, forms_completed: 0, forms_required: 0 }],
    payments: [], pnmLeads: [], events: [], rsvps: [], tasks: [], reimbursements: [], budgets: [], orgType: "fraternity",
  };
  it("a group that has done nothing yet has no score, not 100", () => {
    expect(computeHealthScore(empty).composite).toBeNull();
  });
  it("adding a recruit does not lower it before any bid is out", () => {
    const tasks = [{ status: "done" }];
    const before = computeHealthScore({ ...empty, tasks }).composite;
    expect(computeHealthScore({ ...empty, tasks, pnmLeads: [{ status: "lead" }] }).composite).toBe(before);
    expect(computeHealthScore({ ...empty, tasks, pnmLeads: [{ status: "bid_extended" }] }).composite).toBeLessThan(before!);
  });
});

it("a charge is late once its due date is over, not on the day itself", () => {
  const charge = [{ member_id: "m1", amount: 40, paid_amount: 0, status: "pending", due_date: "2027-01-14" }];
  const onTheDay = new Date("2027-01-14T18:00:00Z");
  const dayAfter = new Date("2027-01-15T18:00:00Z");
  expect(membersOwing(charge, onTheDay)[0].overdue).toBe(false);
  expect(membersOwing(charge, dayAfter)[0].overdue).toBe(true);
  expect(memberBalance(charge, "m1", onTheDay).overdue).toBe(false);
  expect(memberBalance(charge, "m1", dayAfter).overdue).toBe(true);
});

it("a trip nobody has planned yet is 0% ready", () => {
  const input = { trip: {}, rosterCount: 0, confirmedCount: 0, driversCount: 0, hotelAssignedCount: 0, members: [{ id: "p1", full_name: "Riley", membership_status: "active" }], waivers: [] };
  expect(computeTravelReadiness(input as unknown as Parameters<typeof computeTravelReadiness>[0]).score).toBe(0);
});

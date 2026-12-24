/** Money screens and reminder jobs use every charge, past the 1,000 rows one query returns and the few hundred ids one request can carry. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, writesTo, type FakeDb } from "./02-fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => fakeClient(db, "service") }));
const notify = vi.hoisted(() => vi.fn(async (_client: unknown, _message: { userId: string }) => ({ error: null })));
vi.mock("@/lib/notifications", () => ({ createNotification: notify }));
const push = vi.hoisted(() => vi.fn());
vi.mock("@/lib/push-notifications", () => ({ dispatchPushForNotification: push }));
vi.mock("@/lib/cron-auth", () => ({ isAuthorizedCronRequest: () => true }));

import { GET as payments } from "@/app/api/payments/route";
import { GET as plans } from "@/app/api/payments/plans/route";
import { POST as remind } from "@/app/api/payments/remind/route";
import { POST as financeRemind } from "@/app/api/finance/dues/remind/route";
import { GET as dashboard } from "@/app/api/finance/dashboard/route";
import { GET as transactions } from "@/app/api/finance/transactions/route";
import { GET as ledger } from "@/app/api/budget/ledger/route";
import { GET as reimbursements } from "@/app/api/reimbursements/route";
import { GET as overdueJob } from "@/app/api/cron/overdue-dues/route";
import { GET as recurringJob } from "@/app/api/cron/recurring-dues/route";
import { GET as nudgeJob } from "@/app/api/cron/task-nudges/route";
import { applyBudgetSync } from "@/lib/budget-sync";
import { fetchAllIn } from "@/lib/supabase/paging";

const ORG = "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a10";
const MANY = 2300;
const many = (make: (i: number) => Record<string, unknown>, n = MANY) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${String(i).padStart(5, "0")}`, org_id: ORG, ...make(i) }));
type Get = (r: Request) => Promise<Response>;
const get = (route: Get, query = "") => route(new Request(`https://t.test/api?org_id=${ORG}${query}`));
const post = (route: Get, body = {}) => route(new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ orgId: ORG, ...body }) }));

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://db.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test";
  notify.mockClear();
  push.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const profile = { user_id: "u1", full_name: "One", email: "one@example.test" };
  db = createFakeDb();
  db.tables = {
    organizations: [{ id: ORG, name: "Chapter", settings: {} }],
    org_members: [{ id: "om1", org_id: ORG, user_id: "u1", role: "president", status: "active" }],
    member_profiles: [{ id: "m1", org_id: ORG, membership_status: "active", ...profile }],
    payments: many((i) => ({ member_id: "m1", amount: 10, paid_amount: 4, status: "partial", due_date: i === MANY - 1 ? "2020-01-01" : "2020-02-01", payment_items: { category: "dues" }, member_profiles: profile })),
    get payment_charges() { return this.payments; },
    payment_plans: many((i) => ({ created_at: String(i).padStart(5, "0"), payments: { member_id: "m1" } })),
    reimbursements: many((i) => ({ amount: 2, status: "paid", category: "Food", submitted_by: i < 1200 ? "u1" : "u2", created_at: String(i).padStart(5, "0") })),
    finance_transactions: many((i) => ({ source: "plaid", amount: -1, category_key: "misc", occurred_at: new Date(Date.now() - i * 1000).toISOString(), description: i === MANY - 1 ? "Oldest" : "Coffee" })),
    budgets: [{ id: "b1", org_id: ORG, event_id: null, budget_lines: [{ id: "l1", category: "Reimbursements (paid)", type: "expense", actual: 50 }] }],
  };
});

describe("money screens", () => {
  it("payments: every charge, earliest due first", async () => {
    const rows = await (await get(payments)).json();
    expect(rows).toHaveLength(MANY);
    expect(rows[0].due_date).toBe("2020-01-01");
  });
  it("payment plans: every plan, newest first", async () => {
    const rows = await (await get(plans)).json();
    expect(rows).toHaveLength(MANY);
    expect(rows[0].id).toBe("r02299");
  });
  it("finance dashboard: all dues and all spending", async () => {
    const { stats, memberStats } = await (await get(dashboard)).json();
    expect(stats).toMatchObject({ duesCollected: MANY * 4, duesOutstanding: MANY * 6, totalSpent: MANY });
    expect(memberStats.partial).toBe(MANY);
  });
  it("transactions: the screen shows the latest 100; a download and a search cover all", async () => {
    expect((await (await get(transactions)).json()).transactions).toHaveLength(100);
    expect((await (await get(transactions, "&export=csv")).text()).split("\n")).toHaveLength(MANY + 1);
    expect((await (await get(transactions, "&q=oldest")).json()).transactions).toHaveLength(1);
  });
  it("budget ledger: all income and all reimbursements", async () => {
    expect((await (await get(ledger)).json()).ledger).toMatchObject({ totalCollected: MANY * 4, totalPaidReimbursements: MANY * 2 });
  });
  it("reimbursements: finance officers see all, a member sees all of their own", async () => {
    expect(await (await get(reimbursements)).json()).toHaveLength(MANY);
    db.tables.org_members[0].role = "general_member";
    expect(await (await get(reimbursements)).json()).toHaveLength(1200);
  });
  it.each([["payments", payments, "payment_charges"], ["finance dashboard", dashboard, "payments"], ["spending", dashboard, "finance_transactions"], ["ledger", ledger, "reimbursements"], ["reimbursements", reimbursements, "reimbursements"]])(
    "%s: a failed read is an error, not a zero", async (_name, route, table) => {
      db.failOn.add(`${table}.select`);
      expect((await get(route)).status).toBe(500);
    });
});

describe("budget sync", () => {
  const sync = () => applyBudgetSync(fakeClient(db, "service") as never, ORG, "b1");
  it("writes the full totals", async () => {
    await sync();
    expect(writesTo(db, "budget_lines").map((w) => (w.values as { actual: number }).actual).sort()).toEqual([MANY * 2, MANY * 4]);
  });
  it.each(["payments", "reimbursements"])("changes nothing when %s can't be read", async (table) => {
    db.failOn.add(`${table}.select`);
    await expect(sync()).rejects.toThrow("not changed");
    expect(writesTo(db, "budget_lines")).toHaveLength(0);
  });
});

describe("dues reminders", () => {
  it("both reminder buttons cover every unpaid charge", async () => {
    expect(await (await post(financeRemind)).json()).toEqual({ sent: MANY });
    expect((await (await post(remind, { sendVia: "in_app" })).json()).reminded).toBe(MANY);
    expect((await (await post(remind, { sendVia: "in_app", paymentIds: db.tables.payments.map((p) => p.id) })).json()).reminded).toBe(MANY);
  });
  it("leaving out payment plans works however many there are", async () => {
    expect((await (await post(remind, { sendVia: "in_app", includePaymentPlans: false })).json()).reminded).toBe(0);
  });
  it.each(["payments", "payment_plans", "hardship_requests"])("reminds nobody when %s can't be read", async (table) => {
    db.failOn.add(`${table}.select`);
    expect((await post(remind, { sendVia: "in_app", includePaymentPlans: false, includeHardship: false })).status).toBe(500);
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("nightly jobs", () => {
  it("overdue dues: marks every late charge, and sends each person one push", async () => {
    expect(await (await get(overdueJob)).json()).toMatchObject({ markedOverdue: MANY, notified: 1 });
    expect(push).toHaveBeenCalledTimes(1);
    // The database adds the in-app alert; a second one here would be a duplicate.
    expect(notify).not.toHaveBeenCalled();
    expect(new Set(db.tables.payments.map((p) => p.status))).toEqual(new Set(["overdue"]));
  });
  it("overdue dues: a failed update announces nothing and reports the failure", async () => {
    db.failOn.add("payments.update");
    expect((await get(overdueJob)).status).toBe(500);
    expect(push).not.toHaveBeenCalled();
  });
  it("recurring dues: a member list that can't be read is billed on the next run", async () => {
    const last = "2020-01-01T00:00:00Z";
    db.tables.payment_items = [{ id: "i1", org_id: ORG, amount: 5, recurring: true, recurring_interval: "monthly", last_recurring_at: last }];
    db.tables.payments = [];
    db.failOn.add("member_profiles.select");
    expect(await (await get(recurringJob)).json()).toMatchObject({ generated: 0 });
    expect(db.tables.payment_items[0].last_recurring_at).toBe(last);
    db.failOn.clear();
    expect(await (await get(recurringJob)).json()).toMatchObject({ generated: 1 });
    expect(await (await get(recurringJob)).json()).toMatchObject({ generated: 0 });
  });
  it("overdue tasks: people assigned to any of the tasks are nudged", async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    db.tables.organizations[0].timezone = "UTC";
    db.tables.tasks = many(() => ({ title: "Late", status: "todo", due_date: yesterday, assigned_to: null }));
    db.tables.task_assignees = many((i) => ({ task_id: `r${String(i).padStart(5, "0")}`, user_id: `a${i}` }));
    expect(await (await get(nudgeJob)).json()).toMatchObject({ tasksScanned: MANY, notified: MANY });
  });
});

it("fetchAllIn asks in batches, once per id, and stops on an error", async () => {
  const batches: string[][] = [];
  const client = fakeClient(db, "user");
  const ids = db.tables.payments.map((p) => String(p.id));
  const load = () => fetchAllIn([...ids, ids[0]], (batch) => { batches.push(batch); return client.from("payments").select("id").in("id", batch) as never; });
  expect((await load()).data).toHaveLength(MANY);
  expect(Math.max(...batches.map((b) => b.length))).toBe(100);
  db.failOn.add("payments.select");
  expect(await load()).toMatchObject({ data: null, error: { message: "db failure" } });
});

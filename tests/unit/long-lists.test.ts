/** Totals, exports and reminders use every row, past the 1,000 the project returns for one query. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));
const notify = vi.hoisted(() => vi.fn(async (_client: unknown, _message: { userId: string }) => ({ error: null })));
vi.mock("@/lib/notifications", () => ({ createNotification: notify }));

import { GET as points } from "@/app/api/member-points/route";
import { GET as pointsExport } from "@/app/api/member-points/export/route";
import { GET as rsvps } from "@/app/api/events/rsvps/route";
import { GET as responses } from "@/app/api/forms/responses/route";
import { GET as signers } from "@/app/api/forms/signers/route";
import { POST as remind } from "@/app/api/forms/remind/route";
import { GET as rewind } from "@/app/api/reports/semester-rewind/route";
import { GET as deliveries } from "@/app/api/comms/deliveries/route";

const ORG = "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a10";
const MANY = 2300;
const many = (make: (i: number) => Record<string, unknown>, n = MANY) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${String(i).padStart(5, "0")}`, ...make(i) }));
const get = (route: (r: Request) => Promise<Response>, query = "") => route(new Request(`https://t.test/api?org_id=${ORG}&orgId=${ORG}${query}`));

beforeEach(() => {
  notify.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = createFakeDb();
  db.tables = {
    organizations: [{ id: ORG, name: "Chapter", type: "fraternity", settings: {} }],
    org_members: [{ org_id: ORG, user_id: "u1", role: "president", status: "active" }],
    member_profiles: ["m1", "m2"].map((id, i) => ({ id, org_id: ORG, user_id: `u${i + 1}`, full_name: `Member ${id}`, membership_status: "active" })),
    // The last member's rows all come after the first 1,000.
    member_point_entries: many((i) => ({ org_id: ORG, member_id: i < 1200 ? "m1" : "m2", points: 1, entry_type: "earned", category: "Service", created_at: new Date(1.8e12 + i * 1000).toISOString() })),
    events: [{ id: "e1", org_id: ORG, title: "Meeting" }],
    event_rsvps: many(() => ({ event_id: "e1", member_id: "m1", status: "going", checked_in: true })),
    forms: [{ id: "f1", org_id: ORG, title: "Waiver", is_required: true, fields: [] }],
    form_responses: many((i) => ({ form_id: "f1", member_id: i === MANY - 1 ? "m2" : "m1", submitted_at: "2026-12-01" })),
    payments: many(() => ({ org_id: ORG, amount: 10, paid_amount: 4, status: "partial" })),
    scheduled_messages: [{ id: "s1", org_id: ORG, channel: "sms" }],
    message_deliveries: many((i) => ({ scheduled_message_id: "s1", status: i < 2000 ? "delivered" : "failed" })),
  };
});

describe("lists longer than 1,000 rows", () => {
  it("points page: every entry, newest first", async () => {
    const { entries } = await (await get(points)).json();
    expect(entries).toHaveLength(MANY);
    expect(entries[0].id).toBe("r02299");
  });

  it("points page: a member gets all of their own entries and nobody else's", async () => {
    db.tables.org_members[0].role = "general_member";
    const { entries } = await (await get(points)).json();
    expect(entries).toHaveLength(1200);
    expect(new Set(entries.map((e: { member_id: string }) => e.member_id))).toEqual(new Set(["m1"]));
  });

  it("points export: full totals for everyone", async () => {
    const csv = await (await get(pointsExport)).text();
    expect(csv).toContain('"Member m1",1200,1200');
    expect(csv).toContain('"Member m2",1100,1100');
  });

  it("event check-ins and RSVPs are all counted", async () => {
    const body = await (await get(rsvps)).json();
    expect(body.counts.e1).toEqual({ going: MANY, checkedIn: MANY });
    expect(body.rsvps).toHaveLength(MANY);
  });

  it("forms: counts, the export and who has signed", async () => {
    expect((await (await get(responses)).json()).counts.f1).toBe(MANY);
    expect((await (await get(responses, "&form_id=f1&export=csv")).text()).split("\r\n")).toHaveLength(MANY + 1);
    expect((await (await get(signers)).json()).forms.f1).toMatchObject({ signed: 2, notSigned: 0 });
  });

  it("semester report: all money and all check-ins", async () => {
    const { summary } = await (await get(rewind)).json();
    expect(summary).toMatchObject({ totalRevenue: MANY * 4, unpaidBalances: MANY * 6, totalCheckIns: MANY });
  });

  it("message deliveries: failures past the first 1,000 show up", async () => {
    const { messages } = await (await get(deliveries)).json();
    expect(messages[0].counts).toMatchObject({ delivered: 2000, failed: 300 });
  });
});

describe("form reminders", () => {
  const send = () => remind(new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ orgId: ORG }) }));

  it("nobody who signed is reminded", async () => {
    await send();
    expect(notify).not.toHaveBeenCalled();
  });

  it("only the person who has not signed is reminded", async () => {
    db.tables.form_responses.pop();
    await send();
    expect(notify.mock.calls.map(([, message]) => message.userId)).toEqual(["u2"]);
  });

  it("nobody is reminded when the signatures can't be read", async () => {
    db.failOn.add("form_responses.select");
    expect((await send()).status).toBe(500);
    expect(notify).not.toHaveBeenCalled();
  });
});

it.each([
  ["points page", points, "member_point_entries"],
  ["points export", pointsExport, "member_point_entries"],
  ["semester report", rewind, "payments"],
])("%s: a failed read is an error, not a zero", async (_name, route, table) => {
  db.failOn.add(`${table}.select`);
  expect((await get(route)).status).toBe(500);
});

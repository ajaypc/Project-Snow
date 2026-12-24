/** Members appeal decisions about them. Who may appeal what is proved in 18_member_appeals.test.sql. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, writesTo, type FakeDb } from "./02-fake-db";

let db: FakeDb;
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const client = fakeClient(db, "user");
    return { ...client, rpc: (fn: string, args: never) => (fn === "file_standards_appeal" ? rpc(args) : client.rpc(fn, args)) };
  },
  createServiceClient: async () => fakeClient(db, "service"),
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notifications", () => ({ notify }));

import { POST as appeal } from "@/app/api/standards/appeals/route";
import { PATCH as updateCase } from "@/app/api/standards/cases/route";
import { decisionState, type Decision } from "@/components/standards/my-decisions";

const ORG = "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a10", CASE = "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a11";
const send = (route: (r: Request, a: { params: Promise<Record<string, never>> }) => Promise<Response>, body: object) =>
  route(new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ orgId: ORG, caseId: CASE, ...body }) }), { params: Promise.resolve({}) });

beforeEach(() => {
  notify.mockReset();
  rpc.mockReset().mockResolvedValue({ data: true, error: null });
  db = createFakeDb();
  db.tables = {
    organizations: [{ id: ORG, settings: {} }],
    org_members: [{ org_id: ORG, user_id: "u1", role: "general_member", status: "active" }],
    standards_cases: [{ id: CASE, org_id: ORG, status: "appealed", appealed_at: "2026-12-01", appeal_notes: "Why" }],
  };
});

describe("a member files an appeal", () => {
  it("sends their reason and tells standards officers, not the member, with no details", async () => {
    expect((await send(appeal, { reason: "  I was away  " })).status).toBe(201);
    expect(rpc).toHaveBeenCalledWith({ p_org_id: ORG, p_case_id: CASE, p_reason: "I was away" });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({ to: { permission: "manage_standards" }, excludeUserIds: ["u1"] });
    expect(JSON.stringify(notify.mock.calls[0][0])).not.toContain("I was away");
  });

  it("explains when the decision can't be appealed, and alerts nobody", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const r = await send(appeal, { reason: "Again" });
    expect([r.status, (await r.json()).error]).toEqual([409, expect.stringContaining("already appealed")]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("refuses an empty reason and people outside the chapter", async () => {
    expect((await send(appeal, { reason: "   " })).status).toBe(400);
    db.tables.org_members = [];
    expect((await send(appeal, { reason: "x" })).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("officers decide the appeal", () => {
  const change = async (body: object) => {
    db.tables.org_members[0].role = "standards_chair";
    expect((await send(updateCase, body)).status).toBe(200);
    return writesTo(db, "standards_cases")[0].values as Record<string, unknown>;
  };

  it("upholding keeps the appeal date, so the decision is final", async () => {
    expect(await change({ status: "resolved" })).not.toHaveProperty("appealed_at");
  });
  it("reopening clears it, so the next decision can be appealed", async () => {
    expect(await change({ status: "open" })).toMatchObject({ appealed_at: null });
  });
  it("recording an appeal for the member saves its text and date", async () => {
    expect(await change({ status: "appealed", appealNotes: "Told me in person" })).toMatchObject({ appeal_notes: "Told me in person", appealed_at: expect.any(String) });
  });
  it("a member can't use the officers' route", async () => {
    expect((await send(updateCase, { status: "appealed" })).status).toBe(403);
    expect(writesTo(db, "standards_cases")).toHaveLength(0);
  });
});

it("tells the member where their case stands", () => {
  const at = (status: string, appealed_at: string | null) => decisionState({ status, appealed_at } as Decision);
  expect(at("resolved", null)).toMatchObject({ label: "Decided", note: null });
  expect(at("appealed", "2026-12-01").label).toBe("Appeal sent");
  expect(at("resolved", "2026-12-01").note).toContain("the decision stands");
  expect(at("open", null).label).toBe("Reopened");
  expect(at("closed", null).label).toBe("Closed");
});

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
import { PATCH as updateCase, POST as openCase } from "@/app/api/standards/cases/route";
import { decisionState, type Decision } from "@/components/standards/my-decisions";

const ORG = "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a10", CASE = "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a11";
const send = (route: (r: Request, a: { params: Promise<Record<string, never>> }) => Promise<Response>, body: object) =>
  route(new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ orgId: ORG, caseId: CASE, ...body }) }), { params: Promise.resolve({}) });

beforeEach(() => {
  notify.mockReset().mockResolvedValue({ failed: 0 });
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

  it("refuses an empty reason and someone signed out", async () => {
    expect((await send(appeal, { reason: "   " })).status).toBe(400);
    db.userId = null as never;
    expect((await send(appeal, { reason: "x" })).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("leaves the membership check to the database, so a suspended member can appeal", async () => {
    db.tables.org_members = []; // their own row is hidden from them
    expect((await send(appeal, { reason: "x" })).status).toBe(201);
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

describe("telling the member", () => {
  const act = async (from: object, body: object) => {
    db.tables.org_members[0].role = "standards_chair";
    db.tables.member_profiles = [{ id: "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a12", org_id: ORG, user_id: "u-member" }];
    Object.assign(db.tables.standards_cases[0], { respondent_id: "7d1f0a52-3f2e-4c39-9a53-0c6a0f3f7a12", description: "SECRET", appealed_at: null, appeal_notes: null, resolved_at: null }, from);
    return send(updateCase, body);
  };
  const told = () => notify.mock.calls.map(([n]) => n.body as string);

  it("a decision is sent to them alone, even while suspended, and the title gives nothing away", async () => {
    expect((await act({ status: "open" }, { status: "resolved", sanctions: ["Probation"] })).status).toBe(200);
    expect(notify).toHaveBeenCalledTimes(1);
    const sent = notify.mock.calls[0][0];
    expect(sent).toMatchObject({ to: { userIds: ["u-member"] }, includeSuspended: true, link: "/standards/mine" });
    expect(sent.title).not.toMatch(/standards|decision|case|sanction/i);
    expect(JSON.stringify(sent)).not.toMatch(/SECRET|Probation/);
  });

  it("they hear about the result of an appeal, and are not offered another", async () => {
    await act({ status: "appealed", appealed_at: "2026-12-01", appeal_notes: "Why" }, { status: "resolved" });
    await act({ status: "appealed", appealed_at: "2026-12-01", appeal_notes: "Why" }, { status: "open" });
    expect(told()).toEqual([expect.stringContaining("appeal was reviewed"), expect.stringContaining("reopened")]);
    expect(told()[0]).not.toContain("appeal if you disagree");
  });

  it.each([
    ["a hearing in an undecided case", { status: "open" }, { status: "hearing_scheduled", hearingDate: "2027-01-05" }],
    ["new notes", { status: "resolved" }, { notes: "x" }],
    ["closing a case already decided", { status: "resolved" }, { status: "closed" }],
    ["pressing the same button twice", { status: "resolved" }, { status: "resolved" }],
    ["reopening a case never appealed", { status: "resolved" }, { status: "open" }],
  ])("%s sends nothing", async (_name, from, body) => {
    expect((await act(from, body)).status).toBe(200);
    expect(notify).not.toHaveBeenCalled();
  });

  it("the decision is saved even when the alert fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    notify.mockResolvedValue({ failed: 1, error: "down" });
    expect((await act({ status: "open" }, { status: "resolved" })).status).toBe(200);
  });

  it("closing keeps the date of the decision", async () => {
    await act({ status: "resolved", resolved_at: "2026-11-01" }, { status: "closed" });
    expect(writesTo(db, "standards_cases")[0].values).not.toHaveProperty("resolved_at");
    await act({ status: "open" }, { status: "closed" });
    expect(writesTo(db, "standards_cases")[1].values).toHaveProperty("resolved_at");
  });

  it("nobody handles a case about themselves", async () => {
    db.userId = "u-member";
    db.tables.org_members[0].user_id = "u-member";
    expect((await act({ status: "open" }, { status: "closed" })).status).toBe(403);
    expect(writesTo(db, "standards_cases")).toEqual([]);
  });
});

describe("opening a case", () => {
  const open = (body: object) => {
    db.tables.org_members[0].role = "standards_chair";
    return send(openCase, { description: "x", ...body });
  };
  it("the audit log doesn't say who it is about", async () => {
    db.tables.member_profiles = [{ id: CASE, org_id: ORG, user_id: "u-member" }];
    expect((await open({ respondentId: CASE, respondentName: "Sam Member" })).status).toBe(201);
    const logged = JSON.stringify(writesTo(db, "audit_logs")[0].values);
    expect(logged).toContain("standards_case_created");
    expect(logged).not.toMatch(new RegExp(`respondent|Sam Member|"${CASE}"`));
  });
  it("someone from another chapter can't be named", async () => {
    db.tables.member_profiles = [{ id: CASE, org_id: "another", user_id: "u-member" }];
    expect((await open({ respondentId: CASE })).status).toBe(400);
    expect(db.writes).toEqual([]);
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

describe("a case that closed by itself", () => {
  it("tells the member they can still appeal", () => {
    const closed = { status: "closed", appealed_at: null } as Decision;
    expect(decisionState({ ...closed, can_appeal: true }).note).toContain("still appeal");
    expect(decisionState({ ...closed, can_appeal: false }).note).toBeNull();
  });
});

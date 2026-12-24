/** Points are given once per person per event or task, and once per request. The database rules are proved in 16_points_awarded_once.test.sql. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notifications", () => ({ createNotification: notify }));
vi.mock("@/lib/activity", () => ({ logActivity: async () => {} }));

import { POST as award } from "@/app/api/attendance-points/award/route";
import { PATCH as review } from "@/app/api/point-requests/[id]/route";
import { PATCH as updateTask } from "@/app/api/tasks/route";

const ORG = "org", OTHER = "other-org";
const json = (body: unknown) => new Request("https://t.test/api", { method: "POST", body: JSON.stringify(body) });
const points = () => db.tables.member_point_entries;
const answer = (action: string) => review(json({ orgId: ORG, action, denialReason: "No proof" }), { params: Promise.resolve({ id: "r1" }) });
const setTask = (status: string, extra = {}) => updateTask(json({ id: "t1", status, ...extra }));

beforeEach(() => {
  notify.mockReset();
  db = createFakeDb();
  db.unique = [
    ["member_point_entries", ["member_id", "event_id"]],
    ["member_point_entries", ["member_id", "task_id"]],
    ["member_point_entries", ["request_id"]],
  ];
  db.tables = {
    org_members: [{ org_id: ORG, user_id: "u1", role: "president", status: "active" }],
    member_profiles: [{ id: "m1", org_id: ORG, user_id: "u1" }, { id: "m1-other", org_id: OTHER, user_id: "u1" }],
    events: [{ id: "e1", org_id: ORG, title: "Meeting", is_point_opportunity: true, point_value: 2 }],
    point_requests: [{ id: "r1", org_id: ORG, member_id: "m1", points_requested: 5, reason: "Helped", status: "pending", member_profiles: { user_id: "u1" } }],
    tasks: [{ id: "t1", org_id: ORG, title: "Set up", status: "todo", point_reward: 3, point_reward_recipient: "completer" }],
    member_point_entries: [],
  };
});

describe("points are awarded once", () => {
  it("event: five awards at the same moment give points once", async () => {
    const body = { orgId: ORG, memberId: "m1", eventId: "e1", eventType: "chapter_meeting" };
    const results = await Promise.all(Array.from({ length: 5 }, async () => (await award(json(body))).json()));
    expect(points()).toHaveLength(1);
    expect(results.filter((r) => r.awarded)).toHaveLength(1);
    expect(results.filter((r) => r.reason === "already_awarded")).toHaveLength(4);
  });

  it("request: of five approvals at once, one goes through and the member is told once", async () => {
    const statuses = (await Promise.all(Array.from({ length: 5 }, () => answer("approve")))).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 400, 400, 400, 400]);
    expect(points()).toHaveLength(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(db.tables.point_requests[0]).toMatchObject({ status: "approved", point_entry_id: points()[0].id });
  });

  it("request: approved and denied at once ends as one or the other", async () => {
    await Promise.all([answer("approve"), answer("deny")]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(points()).toHaveLength(db.tables.point_requests[0].status === "approved" ? 1 : 0);
  });

  it("request: goes back to pending when the points can't be saved", async () => {
    db.failOn.add("member_point_entries.insert");
    expect((await answer("approve")).status).toBe(500);
    expect(db.tables.point_requests[0]).toMatchObject({ status: "pending", reviewed_by: null });
    expect(notify).not.toHaveBeenCalled();
    db.failOn.clear();
    expect((await answer("approve")).status).toBe(200);
    expect(points()).toHaveLength(1);
  });

  it("task: reopening and finishing again pays nothing more", async () => {
    for (const status of ["done", "todo", "done", "todo", "done"]) expect((await setTask(status)).status).toBe(200);
    expect(points()).toHaveLength(1);
    expect(points()[0]).toMatchObject({ member_id: "m1", task_id: "t1", points: 3 });
  });

  it("task: the reward stays in the task's own chapter, whatever the request says", async () => {
    await setTask("done", { org_id: OTHER });
    expect(points().map((p) => [p.org_id, p.member_id])).toEqual([[ORG, "m1"]]);
  });
});

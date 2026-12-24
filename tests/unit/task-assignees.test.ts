/** Tasks go to the person who was picked, not to someone with a similar name. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

let db: FakeDb;
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));
vi.mock("@/lib/notifications", () => ({ createNotification: notify }));
vi.mock("@/lib/activity", () => ({ logActivity: async () => {} }));

import { PATCH, POST } from "@/app/api/tasks/route";
import { resolveAssignees } from "@/lib/task-assignee";

const ORG = "org";
const json = (body: unknown) => new Request("https://t.test/api", { method: "POST", body: JSON.stringify(body) });
const member = (id: string, full_name: string, preferred_name: string | null = null, account = true) =>
  ({ id, org_id: ORG, full_name, preferred_name, user_id: account ? `user-${id}` : null });
const assignees = () => (db.tables.task_assignees ?? []).map((a) => a.member_id);

beforeEach(() => {
  notify.mockReset();
  db = createFakeDb();
  db.tables = {
    org_members: [{ org_id: ORG, user_id: "u1", role: "president", status: "active" }],
    member_profiles: [member("jones", "Jake Jones"), member("smith", "Jake Smith"), member("smith2", "Jake Smith"),
      member("maria", "Maria Lopez", "Mia"), member("new", "Sam Lee", null, false), { ...member("away", "Zoe Far"), org_id: "other" }],
    tasks: [{ id: "t1", org_id: ORG, title: "Set up", status: "todo", point_reward: 0 }],
  };
});

describe("picking people for a task", () => {
  it("a new task goes to, and notifies, exactly the member picked", async () => {
    expect((await POST(json({ orgId: ORG, title: "New", assigneeMemberIds: ["smith2"] }))).status).toBe(201);
    expect(assignees()).toEqual(["smith2"]);
    expect(db.tables.tasks[1]).toMatchObject({ assigned_to: "user-smith2", assignee_name: "Jake Smith" });
    expect(notify.mock.calls.map(([, n]) => n.userId)).toEqual(["user-smith2"]);
  });

  it("so does an edited task", async () => {
    expect((await PATCH(json({ id: "t1", assigneeMemberIds: ["smith2", "maria"] }))).status).toBe(200);
    expect(assignees()).toEqual(["smith2", "maria"]);
    expect(db.tables.tasks[0]).toMatchObject({ assigned_to: "user-smith2", assignee_name: "Jake Smith +1 more" });
  });

  it("someone doing the task can save it, but not hand it to someone else", async () => {
    db.tables.org_members[0].role = "general_member";
    db.tables.task_assignees = [{ task_id: "t1", user_id: "u1", member_id: "jones" }];
    expect((await PATCH(json({ id: "t1", title: "Set up chairs", assigneeMemberIds: ["jones"], assignedPosition: null }))).status).toBe(200);
    expect(db.tables.tasks[0].title).toBe("Set up chairs");
    for (const change of [{ assigneeMemberIds: ["maria"] }, { assigneeMemberIds: [] }, { assigneeNames: ["Mia"] }, { assignedPosition: "president" }]) {
      expect((await PATCH(json({ id: "t1", ...change }))).status).toBe(403);
    }
    expect(assignees()).toEqual(["jones"]);

    db.tables.tasks[0].created_by = "u1";
    expect((await PATCH(json({ id: "t1", assigneeMemberIds: ["maria"] }))).status).toBe(200);
    expect(assignees()).toEqual(["maria"]);
  });

  it("an edit can't move a task to another chapter or change who created it", async () => {
    await PATCH(json({ id: "t1", title: "Moved", org_id: "other", created_by: "u9", completed_by: "u9" }));
    expect(db.tables.tasks[0]).toMatchObject({ title: "Moved", org_id: ORG });
    expect(db.tables.tasks[0]).not.toHaveProperty("created_by");
    expect(db.tables.tasks[0]).not.toHaveProperty("completed_by");
  });

  it("someone without an account is named on the task, and another chapter's member is not", async () => {
    await POST(json({ orgId: ORG, title: "New", assigneeMemberIds: ["new"] }));
    expect(db.tables.tasks[1]).toMatchObject({ assigned_to: null, assignee_name: "Sam Lee" });
    await POST(json({ orgId: ORG, title: "Newer", assigneeMemberIds: ["away"] }));
    expect(db.tables.tasks[2]).toMatchObject({ assigned_to: null, assignee_name: null });
  });

  it.each([
    ["Jake Jones", "jones"], ["jake jones", "jones"], ["Mia", "maria"], ["Maria", "maria"],
    ["Jake", null], ["Jake Smith", null], ["Jake Brown", null], ["Mar", null], ["Nobody", null],
  ])("typed name %s finds %s", async (name, id) => {
    const [found] = await resolveAssignees(fakeClient(db, "user") as unknown as SupabaseClient, ORG, [name]);
    expect(found.memberId).toBe(id);
    if (!id) expect(found.assigneeName).toBe(name);
  });
});

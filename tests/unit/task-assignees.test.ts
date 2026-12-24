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

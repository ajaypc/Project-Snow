/** Who can put points on a task. The database rule is proved in 17_task_reward_permission.test.sql. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));
vi.mock("@/lib/notifications", () => ({ createNotification: async () => {} }));
vi.mock("@/lib/activity", () => ({ logActivity: async () => {} }));

import { PATCH, POST } from "@/app/api/tasks/route";

const ORG = "org";
const json = (body: unknown) => new Request("https://t.test/api", { method: "POST", body: JSON.stringify(body) });
const create = (extra = {}) => POST(json({ orgId: ORG, title: "New task", ...extra }));
const edit = (extra = {}) => PATCH(json({ id: "t1", ...extra }));
const signInAs = (role: string) => { db.tables.org_members = [{ org_id: ORG, user_id: "u1", role, status: "active" }]; };

beforeEach(() => {
  db = createFakeDb();
  db.tables = {
    member_profiles: [{ id: "m1", org_id: ORG, user_id: "u1", full_name: "Pat Doe" }],
    tasks: [{ id: "t1", org_id: ORG, title: "Set up", status: "todo", point_reward: 3, point_reward_recipient: "completer", point_reward_open: false }],
  };
  signInAs("general_member");
});

describe("task rewards", () => {
  it("a member can create a task, but not one that pays points", async () => {
    expect((await create({ pointReward: 0 })).status).toBe(201);
    const refused = await create({ pointReward: 50 });
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toBe("Only people who manage tasks or points can set a reward.");
    expect(db.tables.tasks).toHaveLength(2);
  });

  it.each([
    ["the amount", { pointReward: 50 }],
    ["the amount, by its column name", { point_reward: 50 }],
    ["who gets it", { pointRewardRecipient: "assignees" }],
    ["who it is open to", { pointRewardOpen: true }],
  ])("a member can't change %s", async (_what, change) => {
    expect((await edit(change)).status).toBe(403);
    expect(db.tables.tasks[0]).toMatchObject({ point_reward: 3, point_reward_recipient: "completer", point_reward_open: false });
  });

  it("a member can still edit and finish a task that has a reward", async () => {
    expect((await edit({ title: "Set up chairs", pointReward: 3 })).status).toBe(200);
    expect((await edit({ status: "done" })).status).toBe(200);
    expect(db.tables.member_point_entries).toMatchObject([{ member_id: "m1", points: 3 }]);
  });

  it("an officer can set and change a reward", async () => {
    signInAs("treasurer");
    expect((await create({ pointReward: 5 })).status).toBe(201);
    expect((await edit({ pointReward: 10 })).status).toBe(200);
    expect(db.tables.tasks[0].point_reward).toBe(10);
  });

  it("so can a member whose seat manages points", async () => {
    db.seats = ["manage_points"];
    expect((await create({ pointReward: 5 })).status).toBe(201);
  });
});

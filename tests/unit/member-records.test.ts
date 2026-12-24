/** What members do for themselves only. The database rules are proved in 21_member_write_rules.test.sql. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));

import { GET as elections, PATCH as editElection } from "@/app/api/club/elections/route";
import { POST as vote } from "@/app/api/club/elections/vote/route";
import { POST as logHours } from "@/app/api/club/service-hours/route";
import { POST as comment } from "@/app/api/tasks/comments/route";

const ORG = "org";
const json = (body: object) => new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ orgId: ORG, ...body }) });
const signInAs = (role: string) => {
  db.tables.org_members = [{ id: "om1", org_id: ORG, user_id: "u1", role, status: "active", organizations: { type: "club" } }];
};

beforeEach(() => {
  db = createFakeDb();
  db.tables = {
    club_elections: [
      { id: "open", org_id: ORG, status: "open", closes_at: null },
      { id: "closed", org_id: ORG, status: "closed", closes_at: "2026-01-01T00:00:00Z" },
    ],
    club_election_candidates: [{ id: "ann", election_id: "open" }, { id: "bo", election_id: "closed" }],
    member_profiles: [{ id: "me", org_id: ORG, user_id: "u1", full_name: "Pat Doe" }, { id: "other", org_id: ORG, user_id: "u2", full_name: "Sam" }],
    profiles: [{ id: "u1", full_name: "Pat Doe" }],
    tasks: [{ id: "t1", org_id: ORG }],
  };
  signInAs("general_member");
});

describe("elections", () => {
  it("show the turnout while voting is open, and the result once it closes", async () => {
    db.answers.club_election_totals = [{ election_id: "open", candidate_id: null, votes: 3 }, { election_id: "closed", candidate_id: "bo", votes: 5 }];
    const { elections: list } = await (await elections(new Request("https://t.test/api?org_id=org"))).json();
    expect(list).toMatchObject([
      { id: "open", totalVotes: 3, candidates: [{ id: "ann", votes: null }] },
      { id: "closed", totalVotes: 5, candidates: [{ id: "bo", votes: 5 }] },
    ]);
  });

  it("take a vote only for someone standing in that election, while it is open", async () => {
    expect((await vote(json({ electionId: "open", candidateId: "ann" }))).status).toBe(200);
    expect((await vote(json({ electionId: "open", candidateId: "bo" }))).status).toBe(400);
    expect((await vote(json({ electionId: "closed", candidateId: "bo" }))).status).toBe(400);
    expect(db.tables.club_election_votes).toMatchObject([{ voter_user_id: "u1", candidate_id: "ann" }]);
  });

  it("can be reopened: the old closing time is cleared", async () => {
    signInAs("president");
    expect((await editElection(json({ id: "closed", status: "open" }))).status).toBe(200);
    expect(db.tables.club_elections[1]).toMatchObject({ status: "open", closes_at: null });
  });
});

it("members log their own service hours, unverified; roster editors log anyone's", async () => {
  const hours = { hours: 2, organizationServed: "Food bank" };
  expect((await logHours(json({ ...hours, memberId: "other" }))).status).toBe(403);
  expect((await logHours(json(hours))).status).toBe(200);
  signInAs("president");
  expect((await logHours(json({ ...hours, memberId: "other" }))).status).toBe(200);
  expect(db.tables.club_service_hours).toMatchObject([{ member_id: "me", verified: false }, { member_id: "other", verified: true }]);
});

it("a comment carries the writer's own name, whatever the browser sends", async () => {
  await comment(json({ taskId: "t1", body: "Done", authorName: "The President" }));
  expect(db.tables.task_comments).toMatchObject([{ author_id: "u1", author_name: "Pat Doe" }]);
});

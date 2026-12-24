/**
 * Which permission each route asks for. The caller here has no permissions
 * from their role and one or more from a seat, so a route that decided from
 * the role again, or asked for the wrong permission, fails.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { canViewDocument } from "@/lib/document-access";
import { PERMISSION_KEYS, type Permission } from "@/lib/permissions";
import { createFakeDb, fakeClient, writesTo, type FakeDb } from "./02-fake-db";
import { ROLE_GRANTS, roleHas } from "./role-grants";

let db: FakeDb;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => fakeClient(db, "user"),
  createServiceClient: async () => fakeClient(db, "service"),
}));

// These two are checked before the permission; no key is set, so nothing can be sent or charged.
vi.mock("@/lib/integrations", async (actual) => ({ ...(await actual<object>()), isTwilioConfigured: () => true }));
vi.mock("@/lib/stripe-connect", async (actual) => ({ ...(await actual<object>()), isStripeConnectEnabled: () => true }));

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
/** Route folder, method, the permissions that open it (any one), extra fields, organization type. */
type Case = [route: string, method: Method, anyOf: Permission[], fields?: Record<string, unknown>, orgType?: string];

const TRIP: Permission[] = ["manage_travel", "edit_roster"];
const FORMS: Permission[] = ["manage_org_settings", "manage_documents"];
const POINTS: Permission[] = ["manage_events", "edit_roster"];
const MONEY: Permission[] = ["manage_budget", "view_payments", "manage_payments"];
const REVIEW: Permission[] = ["manage_payments", "manage_budget"];
const PNM_READ: Permission[] = ["view_recruitment", "manage_recruitment"];

const CASES: Case[] = [
  ["alumni", "GET", ["view_reports", "manage_alumni", "view_roster"]],
  ["alumni", "POST", ["manage_alumni", "edit_roster"]],
  ["alumni/campaigns", "POST", ["manage_alumni"]],
  ["alumni/import", "POST", ["manage_alumni", "edit_roster"]],
  ["org/audit-log", "GET", ["manage_org_settings"]],
  ["attendance-point-rules", "PUT", ["manage_events", "edit_roster", "manage_org_settings"]],
  ["attendance-points/award", "POST", ["manage_events"]],
  ["big-little/matches", "POST", ["edit_roster", "manage_recruitment"]],
  ["big-little/matches", "PATCH", ["edit_roster", "manage_recruitment"]],
  ["budget", "GET", MONEY],
  ["budget", "POST", ["manage_budget"]],
  ["budget", "PATCH", ["manage_budget"]],
  ["budget", "DELETE", ["manage_budget"]],
  ["budget/ledger", "GET", MONEY],
  ["budget/sync", "POST", ["manage_budget"]],
  ["club/elections", "POST", ["manage_org_settings"], {}, "club"],
  ["club/elections", "PATCH", ["manage_org_settings"], {}, "club"],
  ["club/elections/candidates", "POST", ["edit_roster"], {}, "club"],
  ["club/membership", "POST", ["edit_roster"], {}, "club"],
  ["club/membership", "PATCH", ["edit_roster"], {}, "club"],
  ["club/service-goals", "PUT", ["edit_roster"], {}, "club"],
  ["club/service-hours", "PATCH", ["edit_roster"], {}, "club"],
  ["comms/announcements", "POST", ["send_announcements"]],
  ["comms/announcements", "DELETE", ["send_announcements"]],
  ["comms/approvals", "POST", ["send_mass_texts"], { approve: false }],
  ["comms/email-blast", "POST", ["send_mass_texts"], { audience: "all" }],
  ["comms/process-scheduled", "POST", ["send_mass_texts"]],
  ["comms/sms", "POST", ["send_mass_texts"], { preview: true, audience: "all" }],
  ["document-folders", "POST", ["manage_documents"]],
  ["document-folders", "PATCH", ["manage_documents"]],
  ["document-folders", "DELETE", ["manage_documents"]],
  ["documents/[id]/version", "POST", ["manage_documents"]],
  ["equipment", "POST", ["manage_equipment", "admin"]],
  ["events/[id]", "PATCH", ["manage_events"]],
  ["events/[id]/attendance-export", "GET", ["manage_events"]],
  ["events/[id]/chapter-qr", "GET", ["manage_events"]],
  ["events/[id]/hub", "POST", ["manage_events", "manage_incidents"]],
  ["events/checkin/scan", "POST", ["manage_events"]],
  ["events/gallery/approve", "POST", ["approve_photos", "manage_events"]],
  ["events/gallery/settings", "PATCH", ["manage_events"]],
  ["events/guest-stats", "GET", ["manage_incidents", "manage_events"]],
  ["events/invites", "POST", ["manage_recruitment", "manage_events"]],
  ["events/polls", "POST", ["manage_events"]],
  ["forms/[formId]/signers", "GET", FORMS],
  ["forms/[formId]/signers", "POST", FORMS],
  ["forms/remind", "POST", FORMS],
  ["forms/responses", "GET", FORMS, { export: "csv" }],
  ["forms/signers", "GET", FORMS],
  ["governance/meetings", "POST", ["manage_governance", "manage_org_settings"]],
  ["governance/meetings", "PATCH", ["manage_governance", "manage_org_settings"], { minutes: "Done" }],
  ["governance/votes", "POST", ["manage_org_settings"]],
  ["governance/votes", "POST", ["manage_org_settings"], { voteId: ID, action: "close" }],
  ["greek/travel", "POST", TRIP],
  ["greek/travel/[tripId]", "PATCH", TRIP],
  ["greek/travel/[tripId]/budget", "POST", TRIP],
  ["greek/travel/[tripId]/charges", "POST", ["manage_travel", "manage_payments"]],
  ["greek/travel/[tripId]/checklist", "POST", TRIP],
  ["greek/travel/[tripId]/itinerary", "POST", TRIP],
  ["greek/travel/[tripId]/seating", "POST", TRIP, { action: "auto_assign" }],
  ["greek/travel/from-event", "POST", TRIP],
  ["greek/travel/templates", "POST", TRIP],
  ["housing/assignments", "POST", ["manage_housing"]],
  ["housing/assignments", "PATCH", ["manage_housing"]],
  ["housing/assignments", "DELETE", ["manage_housing"]],
  ["housing/contacts", "POST", ["manage_housing"]],
  ["housing/contacts", "PATCH", ["manage_housing"]],
  ["housing/contacts", "DELETE", ["manage_housing"]],
  ["housing/rooms", "POST", ["manage_housing"], { roomNumber: "1" }],
  ["housing/rooms", "DELETE", ["manage_housing"]],
  ["housing/rent-charges", "POST", ["manage_housing"]],
  ["incidents/export", "GET", ["manage_incidents"]],
  ["injuries", "POST", ["view_injuries", "manage_injuries"]],
  ["injuries", "PATCH", ["view_injuries", "manage_injuries"]],
  ["integrations/twilio-test", "POST", ["send_mass_texts"]],
  ["interchapter/ideas", "POST", ["manage_events"]],
  ["interchapter/proposals", "POST", ["manage_events"]],
  ["interchapter/proposals", "PATCH", ["manage_events"]],
  ["member-points", "POST", POINTS],
  ["member-points/export", "GET", POINTS],
  ["nme/modules", "POST", ["manage_nme", "edit_roster"]],
  ["nme/modules", "PATCH", ["manage_nme", "edit_roster"]],
  ["nme/modules", "DELETE", ["manage_nme", "edit_roster"]],
  ["nme/progress-report", "GET", ["view_reports", "manage_nme"]],
  ["nme/seed-modules", "POST", ["manage_nme", "manage_org_settings"]],
  ["payments", "POST", ["manage_payments"]],
  ["payments/late-fee", "POST", ["manage_payments"]],
  ["payments/manual", "POST", ["manage_payments"]],
  ["payments/refund", "POST", ["manage_payments"]],
  ["payments/stripe-reconciliation", "GET", ["manage_payments"]],
  ["philanthropy", "POST", ["manage_events", "manage_payments"]],
  ["pnm/analytics", "GET", PNM_READ],
  ["pnm/attendance", "GET", ["view_recruitment"]],
  ["pnm/attendance", "POST", ["manage_recruitment"], { attended: true }],
  ["pnm/enrich-profile", "POST", ["manage_recruitment"]],
  ["pnm/evaluations", "GET", PNM_READ],
  ["pnm/evaluations", "POST", PNM_READ],
  ["pnm/matches", "GET", PNM_READ],
  ["pnm/matches/bulk", "POST", ["manage_recruitment"]],
  ["pnm/relationships", "GET", PNM_READ],
  ["pnm/relationships", "POST", ["manage_recruitment"]],
  ["pnm/stage", "PATCH", ["manage_recruitment"], { stage: "met" }],
  ["point-opportunities", "POST", POINTS],
  ["point-opportunities", "PATCH", POINTS],
  ["point-requests/[id]", "PATCH", POINTS],
  ["reimbursements", "POST", ["view_roster"]],
  ["reimbursements", "PATCH", REVIEW, { action: "approve" }],
  ["reimbursements", "DELETE", REVIEW],
  ["reimbursements/signed-url", "GET", ["view_payments", "manage_budget"]],
  ["risk/checklists", "POST", ["manage_incidents"]],
  ["risk/checklists", "PATCH", ["manage_incidents"]],
  ["risk/items", "PATCH", ["manage_incidents"], { done: true }],
  ["social-calendar", "POST", ["manage_events", "edit_roster"]],
  ["social-calendar", "PATCH", ["manage_events", "edit_roster"]],
  ["social/content-pack", "POST", ["approve_photos", "manage_events"]],
  ["sports/travel/[tripId]", "PATCH", ["manage_travel"], {}, "club_sports"],
  ["sports/travel/[tripId]/charges", "POST", ["manage_travel", "manage_payments"], {}, "club_sports"],
  ["sports/travel/[tripId]/costs", "POST", ["manage_travel"], {}, "club_sports"],
  ["sports/travel/[tripId]/roster", "POST", ["manage_travel"], {}, "club_sports"],
  ["sports/tryouts", "POST", ["manage_tryouts"], {}, "club_sports"],
  ["sports/tryouts", "PATCH", ["manage_tryouts"], {}, "club_sports"],
  ["study-hours", "PATCH", ["edit_roster"]],
  ["study-hours/overrides", "POST", ["edit_roster"]],
  ["study-hours/overrides", "DELETE", ["edit_roster"]],
  ["study-hours/settings", "PATCH", ["edit_roster"]],
  ["tasks/notify", "POST", ["send_mass_texts"], { taskId: ID }],
  ["twilio/send", "POST", ["send_mass_texts", "manage_recruitment"], { recipients: ["+15125550100"] }],
  ["waivers", "GET", ["view_reports", "edit_roster"]],
  ["waivers", "POST", ["manage_waivers", "edit_roster", "manage_forms"], { waiverType: "medical" }],
];

/** These asked nothing, or only "are you a member?", until migrations 227 and 228. */
const EVENTS: Permission[] = ["manage_events"];
const VENDORS: Permission[] = ["manage_vendors", "manage_events"];
CASES.push(
  ["club/membership", "GET", ["edit_roster", "manage_org_settings"], {}, "club"],
  ["coaching", "POST", ["edit_roster"], { noteType: "practice", content: "Run" }, "club_sports"],
  ["documents", "PATCH", ["manage_documents"]],
  ["documents", "DELETE", ["manage_documents"]],
  ["events", "POST", EVENTS],
  ["events/photo-prompts", "POST", ["manage_events", "manage_social"]],
  ["interchapter/messages", "POST", ["manage_interchapter"], { partnerOrgId: OTHER }],
  ["locations/presets", "POST", ["manage_events", "manage_travel"]],
  ["photo-requests", "POST", ["manage_social"], { targetMemberIds: [ID] }],
  ["photo-requests", "PATCH", ["manage_social"]],
  ["photos", "PATCH", ["approve_photos", "manage_events"]],
  ["pnm", "GET", [...PNM_READ, "manage_events"]],
  ["pnm", "POST", ["manage_recruitment"]],
  ["pnm", "PATCH", ["manage_recruitment"]],
  ["pnm", "DELETE", ["manage_recruitment"]],
  ["pr-compliance", "POST", ["manage_social"], { checklist: {} }],
  ["social/collab", "POST", ["manage_social"], { partnerOrgName: "Beta" }],
  ["social/collab", "PATCH", ["manage_social"]],
  ["sports/standings", "POST", EVENTS, { opponent: "Rivals" }, "club_sports"],
  ["sports/standings", "DELETE", EVENTS, {}, "club_sports"],
  ["sports/travel", "POST", ["manage_travel"], {}, "club_sports"],
  ["tournaments/brackets", "POST", EVENTS, { teams: ["A", "B"] }],
  ["tournaments/brackets", "PATCH", EVENTS],
  ["transition/binders", "GET", ["manage_tasks"]],
  ["transition/binders", "POST", ["manage_tasks"]],
  ["vendors", "POST", VENDORS],
  ["vendors", "PATCH", VENDORS],
  ["vendors", "DELETE", VENDORS],
  ["yearbook/sections", "POST", ["manage_social"], { sectionType: "award" }],
  ["yearbook/sections", "DELETE", ["manage_social"]],
);

/** hardship is tested below; the rest, seats included, in 05-permissions.test.ts and 14-permissions.test.ts. */
const CASE = { caseId: ID, case_id: ID };
CASES.push(
  ["standards/cases", "GET", ["view_standards"]],
  ["standards/cases", "POST", ["manage_standards"]],
  ["standards/cases", "PATCH", ["manage_standards"], { ...CASE, status: "resolved" }],
  ["standards/obligations", "GET", ["view_standards"], CASE],
  ["standards/obligations", "POST", ["manage_standards"], { ...CASE, kind: "other" }],
  ["standards/obligations", "PATCH", ["manage_standards"], { status: "done" }],
);
const TESTED_ELSEWHERE = ["hardship", "comms/deliveries", "comms/schedule", "members/[id]", "members/invite", "org/settings"];

/** Enough for every route above to get as far as its permission check. */
const FIELDS: Record<string, unknown> = {
  orgId: ORG, org_id: ORG, id: ID, eventId: ID, event_id: ID, memberId: ID, member_id: ID, tripId: ID, formId: ID, form_id: ID, documentId: ID,
  document_id: ID, budgetId: ID, electionId: ID, pnmId: ID, pnm_id: ID, leadId: ID, albumId: ID, photoId: ID, paymentId: ID, moduleId: ID,
  roomId: ID, checklistId: ID, reimbursement_id: ID, reimbursementId: ID, itemId: ID, matchId: ID, proposalId: ID, requestId: ID,
  budget_id: ID, bigId: ID, littleId: OTHER, pnmIds: [], lineItems: [], bioText: "Bio", consentConfirmed: true, eventType: "social", eventName: "Mixer", bigMemberId: ID, littleMemberId: ID, toOrgId: OTHER, targetOrgId: OTHER, receiverOrgId: OTHER,
  title: "Title", name: "Name", label: "Label", subject: "Subject", body: "Body", message: "Message", description: "Description",
  fullName: "Pat Doe", displayName: "Pat", candidateName: "Pat", applicantName: "Pat", memberName: "Pat", question: "Where?",
  options: ["A", "B"], category: "Other", type: "other", status: "active", action: "approve", stage: "interested", amount: 10,
  points: 5, hours: 2, weeklyGoal: 5, score: 3, goalHours: 5, sessionDate: "2027-01-01", date: "2027-01-01", scheduledDate: "2027-01-01",
  scheduledAt: "2027-01-01T00:00:00Z", startsAt: "2027-01-01T00:00:00Z", phone: "+15125550100", to: "+15125550100",
  storagePath: "a/b.pdf", fileUrl: "https://t.test/a.pdf", fileName: "a.pdf", token: "token", rules: [], rows: [{ full_name: "Pat" }],
  alumni: [{ full_name: "Pat" }], items: [], verified: true, verify: true, approve: true, isCleared: true, fee: 5, lateFee: 5,
  destination: "Austin", startDate: "2027-01-01", endDate: "2027-01-02", role: "President", season: "Fall", year: 2027, dues: 5,
  term: { start: "2027-01-01", end: "2027-05-01", label: "Spring" }, moveOut: "2027-05-01", move_out: "2027-05-01", photoIds: [ID], photo_ids: ID,
  photoStatus: "approved", method: "cash", itemTitle: "Dues", targetHours: 5, hoursRequired: 5, relationshipType: "friend", assignments: [],
};

const members = (status: string, type: string) =>
  [{ id: "m1", org_id: ORG, user_id: "u1", role: "parent", status, organizations: { type, settings: {} } }];

const loadRoute = (route: string) => import(/* @vite-ignore */ resolve("app/api", route, "route.ts"));

// Loading a route can take seconds on a busy machine; do it before the timed tests.
beforeAll(async () => { await Promise.all([...new Set(CASES.map(([route]) => route))].map(loadRoute)); }, 60_000);

/** The status, or "past the check" when the route went on and then needed more than the fake has. */
async function call([route, method, , fields, orgType = "fraternity"]: Case, seats: readonly Permission[], status = "active") {
  db.seats = [...seats];
  db.tables.org_members = members(status, orgType);
  const all = { ...FIELDS, ...fields };
  const url = new URL(`https://t.test/api/${route.replace(/\[\w+\]/g, ID)}`);
  if (method === "GET" || method === "DELETE") {
    for (const [k, v] of Object.entries(all)) if (typeof v === "string") url.searchParams.set(k, v);
  }
  const request = new Request(url, method === "GET" ? {} : { method, body: JSON.stringify(all) });
  const handlers = (await loadRoute(route)) as Record<string, (r: Request, a: unknown) => Promise<Response>>;
  expect(handlers[method], `${route} has no ${method}`).toBeTypeOf("function");
  try {
    return await handlers[method](request, { params: Promise.resolve({ id: ID, tripId: ID, formId: ID }) });
  } catch {
    return "past the check" as const;
  }
}
const statusOf = (answer: Response | "past the check") => (answer === "past the check" ? answer : answer.status);

beforeEach(() => {
  // Nothing here may reach the network.
  vi.stubGlobal("fetch", async () => { throw new Error("no network in tests"); });
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = createFakeDb();
  const row = { id: ID, org_id: ORG, title: "Title", name: "Name", status: "submitted", submitted_by: "someone-else" };
  for (const table of ["events", "documents", "forms", "governance_votes", "greek_travel_trips", "sports_travel_trips", "pnm_leads",
    "sports_injuries", "scheduled_messages", "tasks", "reimbursements", "payments", "budgets", "member_profiles", "housing_rooms", "vendors", "sports_game_results",
    "tournament_brackets", "photos"]) db.tables[table] = [{ ...row }];
  db.tables.organizations = [{ id: ORG, type: "fraternity", name: "Alpha", settings: {} }];
});

/** Every route file, as "folder" under app/api. */
function routeFiles(dir = resolve("app/api"), prefix = ""): Array<{ route: string; source: string }> {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return routeFiles(resolve(dir, entry.name), `${prefix}${entry.name}/`);
    return entry.name === "route.ts" ? [{ route: prefix.slice(0, -1), source: readFileSync(resolve(dir, entry.name), "utf8") }] : [];
  });
}

it("covers every route that refuses by permission", () => {
  const checked = routeFiles()
    .filter(({ source }) => /requirePermission\(|requireAnyPermission\(|requireRecordPermission\(|^\s+permission: |permission: "/m.test(source.replace(/to: \{ permission: .*\}/g, "")))
    .map(({ route }) => route);
  const covered = new Set([...CASES.map(([route]) => route), ...TESTED_ELSEWHERE]);
  expect(checked.filter((route) => !covered.has(route))).toEqual([]);
});

describe.each(CASES)("%s %s needs one of %j", (...args) => {
  const c = args as unknown as Case;
  const [, , anyOf] = c;

  it("refuses someone with none of the permissions, and someone with all the others, writing nothing", async () => {
    expect(statusOf(await call(c, []))).toBe(403);
    expect(statusOf(await call(c, PERMISSION_KEYS.filter((p) => !anyOf.includes(p))))).toBe(403);
    expect(db.writes).toEqual([]);
  });

  it("lets a seat with any one of them in", async () => {
    for (const permission of anyOf) expect(statusOf(await call(c, [permission])), permission).not.toBe(403);
  });

  it("refuses a suspended or invited member who holds them", async () => {
    for (const status of ["suspended", "pending_invite", "removed"]) expect([403, 404], status).toContain(statusOf(await call(c, anyOf, status)));
    expect(db.writes).toEqual([]);
  });

  it("says access couldn't be checked when the lookup fails, writing nothing", async () => {
    db.failOn = new Set(["rpc.has_permission", "rpc.effective_permissions"]);
    expect(statusOf(await call(c, anyOf))).toBe(503);
    expect(db.writes).toEqual([]);
  });
});

/** Routes that answer everyone but show or do more for people with a permission. */
describe("what a seat adds to an answer", () => {
  const ask = async (route: string, method: Method, seats: Permission[], fields?: Record<string, unknown>, type?: string) => {
    const answer = await call([route, method, [], fields, type], seats);
    if (answer === "past the check") throw new Error(`${route} ${method} needs more than the fake has`);
    return { status: answer.status, body: await answer.json() };
  };

  it("point rules say whether the caller may change them", async () => {
    expect((await ask("attendance-point-rules", "GET", [])).body.canManage).toBe(false);
    expect((await ask("attendance-point-rules", "GET", ["edit_roster"])).body.canManage).toBe(true);
  });

  it("the event hub says whether the caller may set it up", async () => {
    expect((await ask("events/[id]/hub", "GET", [])).body.canManage).toBe(false);
    expect((await ask("events/[id]/hub", "GET", ["manage_incidents"])).body.canManage).toBe(true);
  });

  it("the event gallery shows photos waiting for approval only to people who approve them", async () => {
    db.tables.photo_albums = [{ id: ID, org_id: ORG, event_id: ID }];
    db.tables.photos = [{ id: "p1", album_id: ID, status: "pending" }, { id: "p2", album_id: ID, status: "approved" }];
    const shown = async (seats: Permission[]) => JSON.stringify((await ask("events/gallery", "GET", seats)).body);
    expect(await shown([])).not.toContain('"p1"');
    expect(await shown(["approve_photos"])).toContain('"p1"');
  });

  it("reimbursements list the caller's own, or all for people who see money", async () => {
    db.tables.reimbursements = [{ id: "mine", org_id: ORG, submitted_by: "u1" }, { id: "theirs", org_id: ORG, submitted_by: "u2" }];
    const ids = async (seats: Permission[]) => (await ask("reimbursements", "GET", seats)).body.map((r: { id: string }) => r.id);
    expect(await ids([])).toEqual(["mine"]);
    expect(await ids(["view_payments"])).toEqual(["mine", "theirs"]);
  });

  it.each(["member-points", "point-requests"])("%s lists the caller's own, or everyone's for people who run points", async (route) => {
    db.tables.member_profiles = [{ id: "me", org_id: ORG, user_id: "u1" }];
    const rows = [{ id: "mine", org_id: ORG, member_id: "me" }, { id: "theirs", org_id: ORG, member_id: "x" }];
    db.tables.member_point_entries = rows;
    db.tables.point_requests = rows;
    const text = async (seats: Permission[]) => JSON.stringify((await ask(route, "GET", seats, { status: undefined })).body);
    expect(await text([])).not.toContain("theirs");
    expect(await text(["manage_events"])).toContain("theirs");
  });

  it("study hours for someone else need edit_roster, and then count as verified", async () => {
    db.tables.member_profiles = [{ id: "me", org_id: ORG, user_id: "u1" }];
    expect((await ask("study-hours", "POST", [])).status).toBe(403);
    expect((await ask("study-hours", "POST", ["edit_roster"])).body.verified_by).toBe("u1");
  });

  it("service hours logged by someone with edit_roster are verified straight away", async () => {
    const hours = { organizationServed: "Food bank" };
    db.tables.member_profiles[0].user_id = "u1";
    expect((await ask("club/service-hours", "POST", [], hours, "club")).body.verified).toBe(false);
    expect((await ask("club/service-hours", "POST", ["edit_roster"], hours, "club")).body.verified).toBe(true);
  });

  it("only trip managers invite the whole chapter to a trip", async () => {
    const invite = { action: "invite_all" };
    expect((await ask("greek/travel/[tripId]/roster", "POST", [], invite)).status).toBe(403);
    expect((await ask("greek/travel/[tripId]/roster", "POST", ["manage_travel"], invite)).status).toBe(200);
  });

  it("photo uploads follow the chapter's setting", async () => {
    const setting = (who: string) => {
      db.tables.organizations = [{ id: ORG, settings: { photo_permissions: { who_can_upload: who } } }];
    };
    setting("all_members");
    expect((await ask("photos", "POST", [])).status).toBe(201);
    setting("pr_team");
    expect((await ask("photos", "POST", [])).status).toBe(403);
    expect((await ask("photos", "POST", ["approve_photos"])).status).toBe(201);
  });

  it("a new maintenance request alerts whoever holds manage_housing, but not the sender", async () => {
    db.tables.role_permissions = Object.entries(ROLE_GRANTS).flatMap(([role, keys]) => keys.map((permission) => ({ role, permission })));
    const { POST } = await import("@/app/api/housing/maintenance/route");
    db.tables.org_members = [["u1", "president"], ["u2", "vice_president"], ["u3", "secretary"], ["u4", "general_member"]]
      .map(([user_id, role]) => ({ org_id: ORG, user_id, role, status: "active" }));
    const body = JSON.stringify({ orgId: ORG, description: "The sink leaks" });
    expect((await POST(new Request("https://t.test/api", { method: "POST", body }))).status).toBe(201);
    const told = writesTo(db, "notifications").flatMap((w) => [w.values].flat()).map((n) => n.user_id);
    expect(told).toEqual(["u2"]);
  });

  it("a maintenance request can be moved by an officer, or by a seat that manages housing", async () => {
    const move = { status: "in_progress" };
    db.tables.maintenance_requests = [{ id: ID, org_id: ORG, status: "open", description: "Leak" }];
    expect((await ask("housing/maintenance", "PATCH", ["manage_housing"], move)).status).toBe(200);
    expect((await ask("housing/maintenance", "PATCH", ["view_roster"], move)).status).toBe(403);
    db.tables.maintenance_requests = [{ id: ID, org_id: ORG, status: "open", description: "Leak" }];
    expect(statusOf(await call(["housing/maintenance", "PATCH", [], move], ["manage_housing"], "suspended"))).toBe(403);
  });

  it("hardship requests need both manage_payments and a reviewer role", async () => {
    const decide = { status: "approved" };
    expect((await ask("hardship", "PATCH", ["manage_payments"], decide)).status).toBe(403);
    const asRole = async (role: string) => {
      const { PATCH } = await import("@/app/api/hardship/route");
      db.seats = [];
      db.tables.org_members = [{ org_id: ORG, user_id: "u1", role, status: "active" }];
      const body = JSON.stringify({ ...FIELDS, ...decide });
      return (await PATCH(new Request("https://t.test/api/hardship", { method: "PATCH", body }))).status;
    };
    db.tables.hardship_requests = [];
    expect(await asRole("vice_president")).toBe(403);
    expect(await asRole("treasurer")).not.toBe(403);
  });
});

/** Private documents: officers, or a seat with manage_documents. */
describe("canViewDocument", () => {
  const holding = (...held: Permission[]) => (permission: Permission) => held.includes(permission);

  it("needs view_documents, and more for a private one", () => {
    expect(canViewDocument(holding(), "president", false)).toBe(false);
    expect(canViewDocument(holding("view_documents"), "general_member", false)).toBe(true);
    expect(canViewDocument(holding("view_documents"), "general_member", true)).toBe(false);
    expect(canViewDocument(holding("view_documents", "manage_documents"), "general_member", true)).toBe(true);
    expect(canViewDocument(holding("view_documents"), "secretary", true)).toBe(true);
  });
});

/**
 * These routes used to list roles next to the permission. Each listed role
 * holds the permission in the database, so dropping the lists kept everyone in.
 */
it.each([
  ["edit_roster", "tryouts", ["captain", "co_captain", "coach", "owner", "president"]],
  ["view_injuries", "injury reports", ["captain", "co_captain", "coach", "safety_officer", "owner", "president", "advisor"]],
  ["manage_events", "the social calendar", ["social_chair", "owner", "president"]],
  ["manage_housing", "housing", ["vice_president", "treasurer"]],
  ["manage_payments", "the finance page", ["owner", "president", "vice_president", "treasurer"]],
] as const)("%s covers every role that was listed for %s", (permission, _area, roles) => {
  expect(roles.filter((role) => !roleHas(role, permission))).toEqual([]);
});

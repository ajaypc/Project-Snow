import { idOrNull, isRequestId, pathForLog } from "@/lib/request-id";

/**
 * How people move through the app (table user_journey, migration 233): each
 * page opened, form opened and save. Ids and results only, never what was typed.
 */
export type JourneyStep = { kind: "page" | "form" | "save"; page: string; ago: number; action?: string; status?: number; ms?: number; request?: string };
export const JOURNEY_DAYS = 90;
export const MAX_STEPS = 50;

/**
 * Never recorded: a row with a name and a time would show who sent an
 * anonymous report, how someone voted, or who asked for help with money.
 */
const PRIVATE = /^\/(api\/)?(risk|incidents|greekmatch|hardship|payments\/hardship|governance\/votes|club\/elections\/vote|pnm\/bid-votes|pnm\/evaluations)(\/|$)/;
/** Sent by the page itself, not by something the person did. */
const OWN = /^\/api\/(journey|page-speed|auth|ready|comms\/process-scheduled)(\/|$)/;
const ID = /\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(?=\/|$)/gi;

/** The address without its query, record ids or private links. */
export const pageOf = (url: string) => pathForLog(url).replace(ID, "/[id]");
export const isPrivate = (path: string) => PRIVATE.test(path);

/** What a save was for. A route that isn't here is recorded by its address. */
const WORKFLOWS: Array<[string, string]> = [
  ["POST /api/payments", "Charge dues"], ["POST /api/payments/manual", "Record a check or cash"], ["POST /api/payments/remind", "Send a dues reminder"], ["POST /api/payments/refund", "Refund a payment"],
  ["POST /api/stripe/checkout", "Pay by card"], ["POST /api/budget", "Change the budget"], ["POST /api/reimbursements", "Ask to be paid back"], ["PATCH /api/reimbursements", "Decide on a request to be paid back"],
  ["POST /api/events", "Create an event"], ["PATCH /api/events/[id]", "Edit an event"], ["POST /api/events/rsvp", "Reply to an event"], ["POST /api/events/[id]/checkin", "Check someone in"],
  ["POST /api/tasks", "Assign a task"], ["PATCH /api/tasks", "Update a task"], ["POST /api/comms/announcements", "Post an announcement"], ["POST /api/feed/announcement", "Post an announcement"],
  ["POST /api/documents", "Share a document"], ["POST /api/forms", "Make a form"], ["POST /api/forms/responses", "Fill in a form"], ["POST /api/governance/meetings", "Schedule a meeting"],
  ["POST /api/members/invite", "Invite members"], ["PATCH /api/members/[id]", "Edit a member"], ["PATCH /api/org/memberships", "Change a role or status"], ["POST /api/org/officer-invites", "Invite an officer"], ["POST /api/org/handoffs", "Hand off a seat"], ["POST /api/positions", "Add a position"],
  ["POST /api/onboarding/create-org", "Start a group"], ["POST /api/onboarding/join", "Join with a code"],
  ["POST /api/pnm", "Add a recruit"], ["PATCH /api/pnm/stage", "Move a recruit"], ["POST /api/standards/cases", "Open a standards case"], ["POST /api/standards/appeals", "Appeal a decision"],
  ["POST /api/attendance-points/award", "Award points"], ["POST /api/study-hours", "Log study hours"], ["POST /api/club/service-hours", "Log service hours"], ["POST /api/club/elections", "Start an election"],
  ["POST /api/philanthropy", "Start a campaign"], ["POST /api/alumni", "Add an alum"], ["POST /api/nme/modules", "Add a lesson"], ["POST /api/social-calendar", "Plan a social post"], ["POST /api/photo-albums", "Make an album"],
  ["POST /api/housing/rooms", "Add a room"], ["POST /api/sports/travel", "Plan a trip"], ["POST /api/sports/travel/[id]/charges", "Charge players for a trip"], ["POST /api/greek/travel", "Plan a trip"],
  ["POST /api/equipment", "Update equipment"], ["POST /api/injuries", "Report an injury"], ["POST /api/sports/tryouts", "Run tryouts"], ["PATCH /api/sports/tryouts", "Run tryouts"], ["POST /api/sports/standings", "Record a result"], ["POST /api/coaching", "Save coaching notes"],
];
const NAMES = new Map(WORKFLOWS);
export const workflowName = (action: string) => NAMES.get(action) ?? action;

/** "POST /api/tasks" for a save worth recording, null for anything else. */
export function saveAction(method: string, url: string, here: string): string | null {
  const verb = method.toUpperCase();
  if (!/^(POST|PUT|PATCH|DELETE)$/.test(verb)) return null;
  const { origin, pathname } = new URL(url, here);
  const table = pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
  if (table) return /incident|vote|greekmatch|hardship|evaluation/.test(table) ? null : `${verb} table ${table}`;
  if (origin !== new URL(here).origin || !pathname.startsWith("/api/") || OWN.test(pathname) || isPrivate(pathname)) return null;
  return `${verb} ${pageOf(pathname)}`;
}

const whole = (value: unknown, max: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : null);

/** Checks what a browser sent and turns it into rows. Anything odd is dropped. */
export function readJourney(sent: unknown, who: { user: string; org: string | null }, now = Date.now()) {
  const { visit, steps } = (sent ?? {}) as { visit?: unknown; steps?: unknown };
  const visitId = idOrNull(visit);
  if (!visitId || !Array.isArray(steps)) return [];
  return steps.slice(0, MAX_STEPS).flatMap((value) => {
    const step = (value ?? {}) as Partial<JourneyStep>;
    if (typeof step.page !== "string" || !/^\/[\w\-./[\]]*$/.test(step.page) || isPrivate(step.page)) return [];
    if (step.kind !== "page" && step.kind !== "form" && step.kind !== "save") return [];
    const save = step.kind === "save";
    if (save && (typeof step.action !== "string" || !/^(POST|PUT|PATCH|DELETE) (table [a-z_]+|\/api\/[\w\-./[\]]+)$/.test(step.action) || step.action.length > 120 || isPrivate(step.action.split(" ")[1]))) return [];
    return [{
      user_id: who.user, org_id: who.org, visit_id: visitId, kind: step.kind, page: pageOf(step.page),
      at: new Date(now - (whole(step.ago, 3_600_000) ?? 0)).toISOString(),
      workflow: save ? workflowName(step.action!) : null,
      status: save ? whole(step.status, 599) : null,
      ms: save ? whole(step.ms, 600_000) : null,
      request_id: save && isRequestId(step.request) ? step.request : null,
    }];
  });
}

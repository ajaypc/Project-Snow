import { describe, expect, it } from "vitest";
import { readJourney, saveAction, workflowName } from "@/lib/journey";
import { requestFacts } from "@/lib/request-log";
import { LOG_USER_HEADER } from "@/lib/request-id";

const ID = "11111111-1111-4111-8111-111111111111";
const here = "https://t.test/payments";
const who = { user: ID, org: null };
const read = (...steps: unknown[]) => readJourney({ visit: ID, steps }, who, 1_000_000);

describe("what counts as a save", () => {
  it("names the job, without record ids or the query", () => {
    expect(saveAction("post", `/api/sports/travel/${ID}/charges?x=secret`, here)).toBe("POST /api/sports/travel/[id]/charges");
    expect(workflowName("POST /api/sports/travel/[id]/charges")).toBe("Charge players for a trip");
    expect(saveAction("PATCH", "https://db.test/rest/v1/tasks?id=eq.5", here)).toBe("PATCH table tasks");
  });
  it("ignores reading, other websites and what a page sends by itself", () => {
    for (const [method, url] of [["GET", "/api/tasks"], ["POST", "https://other.test/api/tasks"], ["POST", "/api/journey"], ["POST", "/api/auth/signin"], ["POST", "/api/comms/process-scheduled"]]) expect(saveAction(method, url, here)).toBeNull();
  });
  it("never notes anything that would give away who did something private", () => {
    for (const path of ["/api/incidents", "/api/governance/votes", "/api/club/elections/vote", "/api/pnm/bid-votes/ballot", "/api/pnm/evaluations", "/api/greekmatch/matches", "/api/hardship"]) expect(saveAction("POST", path, here)).toBeNull();
    expect(saveAction("POST", "https://db.test/rest/v1/incident_reports", here)).toBeNull();
    expect(read({ kind: "page", page: "/risk" }, { kind: "page", page: "/payments/hardship" }, { kind: "save", page: "/home", action: "POST /api/incidents", status: 201 })).toEqual([]);
    expect(requestFacts("/api/incidents", { [LOG_USER_HEADER]: ID }).user).toBeNull();
    expect(requestFacts("/api/tasks", { [LOG_USER_HEADER]: ID }).user).toBe(ID);
  });
});

describe("what is kept of what a browser sent", () => {
  it("keeps the step, its time and result", () => {
    expect(read({ kind: "save", page: `/events/${ID}`, action: "POST /api/events/rsvp", status: 200, ms: 12.4, ago: 5000, request: "4k7m2x9p" })).toEqual([
      { user_id: ID, org_id: null, visit_id: ID, kind: "save", page: "/events/[id]", at: new Date(995_000).toISOString(), workflow: "Reply to an event", status: 200, ms: 12, request_id: "4k7m2x9p" }]);
  });
  it("drops anything odd, and never a stranger's words", () => {
    expect(read({ kind: "page", page: "hello" }, { kind: "x", page: "/a" }, null, { kind: "save", page: "/a", action: "POST my secret" })).toEqual([]);
    expect(readJourney({ visit: "no", steps: [{ kind: "page", page: "/a" }] }, who)).toEqual([]);
    expect(readJourney(null, who)).toEqual([]);
    expect(read({ kind: "page", page: "/tasks", note: "typed" })[0]).not.toHaveProperty("note");
  });
});

import http from "node:http";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codeToShow } from "@/components/providers/request-code-notice";
import { isRequestId, newRequestId, pathForLog } from "@/lib/request-id";

const USER = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

let user: { id: string } | null;
let pass: string | undefined;
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: {
  getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: pass ? { access_token: pass } : null } }),
} }) }));
vi.mock("@/lib/supabase/public-config", () => ({
  getSupabaseUrlForServer: () => "http://db.test", getSupabaseAnonKeyForServer: () => "key", isSupabaseConfigured: () => true,
}));

let incoming: Headers | null;
vi.mock("next/headers", () => ({
  headers: () => { if (!incoming) throw new Error("not in a request"); return Promise.resolve(incoming); },
}));

describe("the code", () => {
  it("is short, different each time and easy to read aloud", () => {
    const ids = Array.from({ length: 500 }, newRequestId);
    expect(new Set(ids).size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^[0-9a-z]{8}$/);
    for (const id of ids) expect(id).not.toMatch(/[ilou]/);
    expect(ids.every(isRequestId)).toBe(true);
  });

  it.each(["", "abc", "4k7m2x9p\n[request] {}", "4K7M2X9P", "iloutttt", undefined, ["4k7m2x9p"]])("refuses %j", (value) => {
    expect(isRequestId(value)).toBe(false);
  });
});

describe("the address in the log", () => {
  it.each([
    ["/api/tasks?org_id=1&email=a@b.test", "/api/tasks"],
    ["/pay/secret-token", "/pay/[link]"],
    ["/pay/secret-token?x=1", "/pay/[link]"],
    ["/f/secret-token/done", "/f/[link]/done"],
    ["/pnm-event/secret-token", "/pnm-event/[link]"],
    ["/onboarding/officer-invite/secret-token", "/onboarding/officer-invite/[link]"],
    ["/onboarding/join-night/secret-token", "/onboarding/join-night/[link]"],
    ["/forms", "/forms"],
    ["/payments", "/payments"],
  ])("%s -> %s", (url, path) => expect(pathForLog(url)).toBe(path));
});

describe("middleware", () => {
  beforeEach(() => { user = { id: USER }; pass = undefined; });
  const run = async (path: string, headers: Record<string, string> = {}) =>
    (await import("@/middleware")).default(new NextRequest(`http://app.test${path}`, { headers }));
  /** What the page or route will receive. */
  const passedOn = (res: Response, name: string) =>
    res.headers.get("x-middleware-override-headers")?.split(",").includes(name) ? res.headers.get(`x-middleware-request-${name}`) : null;

  it("does not let a connected AI app's pass in as a sign-in, on private or public pages", async () => {
    pass = `x.${btoa(JSON.stringify({ sub: USER, client_id: "app" }))}.y`;
    for (const path of ["/tasks", "/api/tasks", "/onboarding"]) expect((await run(path)).status).toBe(401);
    pass = `x.${btoa(JSON.stringify({ sub: USER }))}.y`;
    expect((await run("/tasks")).status).toBe(200);
  });

  it("gives the response and the route the same code, with the person and chapter", async () => {
    const res = await run("/tasks", { cookie: `touse_active_org_id=${ORG}` });
    const id = res.headers.get("x-request-id");
    expect(isRequestId(id)).toBe(true);
    expect(passedOn(res, "x-request-id")).toBe(id);
    expect(passedOn(res, "x-log-user")).toBe(USER);
    expect(passedOn(res, "x-log-org")).toBe(ORG);
  });

  it("uses the chapter in the address before the one in the cookie", async () => {
    const res = await run(`/api/tasks?org_id=${OTHER}`, { cookie: `touse_active_org_id=${ORG}` });
    expect(passedOn(res, "x-log-org")).toBe(OTHER);
  });

  it("replaces a code, person or chapter the browser made up", async () => {
    user = null;
    const res = await run("/login", { "x-request-id": "fake", "x-log-user": OTHER, "x-log-org": OTHER });
    expect(isRequestId(res.headers.get("x-request-id"))).toBe(true);
    expect(passedOn(res, "x-request-id")).toBe(res.headers.get("x-request-id"));
    expect(passedOn(res, "x-log-user")).toBeNull();
    expect(passedOn(res, "x-log-org")).toBeNull();
  });

  it("puts a code on refusals and redirects too", async () => {
    user = null;
    const refused = await run("/api/tasks");
    expect(refused.status).toBe(401);
    expect(isRequestId(refused.headers.get("x-request-id"))).toBe(true);
    const moved = await run("/tasks");
    expect(moved.status).toBe(307);
    expect(isRequestId(moved.headers.get("x-request-id"))).toBe(true);
  });
});

describe("the log line", () => {
  const log = vi.spyOn(console, "log");
  beforeEach(() => { log.mockReset().mockImplementation(() => {}); });
  afterEach(() => { log.mockReset(); });

  async function send(path: string, headers: Record<string, string>, code: string | null, status = 200) {
    (await import("@/lib/request-log")).startRequestLog();
    const server = http.createServer((request, response) => {
      request.url = "/rewritten"; // Next may change it on the way.
      if (code) response.setHeader("x-request-id", code);
      response.statusCode = status;
      response.end("done");
    });
    await new Promise<void>((done) => { server.listen(0, "127.0.0.1", done); });
    const { port } = server.address() as { port: number };
    await new Promise<void>((done, fail) => {
      http.get({ host: "127.0.0.1", port, path, headers }, (res) => { res.resume(); res.on("end", done); }).on("error", fail);
    });
    await new Promise((done) => { server.close(done); });
    return log.mock.calls.map(([line]) => String(line)).filter((line) => line.startsWith("[request]"));
  }

  it("says who, where, the result and how long, once", async () => {
    const lines = await send("/api/tasks?email=a@b.test", { "x-log-user": USER, "x-log-org": ORG }, "4k7m2x9p", 500);
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0].slice("[request] ".length));
    expect(line).toEqual({ id: "4k7m2x9p", method: "GET", status: 500, ms: expect.any(Number), user: USER, org: ORG, path: "/api/tasks" });
  });

  it("leaves out files, and pages fetched ahead of a click", async () => {
    expect(await send("/logo.png", {}, null)).toEqual([]);
    expect(await send("/tasks", { "next-router-prefetch": "1" }, "4k7m2x9p")).toEqual([]);
  });
});

describe("logged errors", () => {
  const error = vi.spyOn(console, "error");
  beforeEach(() => { error.mockReset().mockImplementation(() => {}); });
  afterEach(() => { error.mockReset(); incoming = null; });

  it("carry the request's code, and never the row's details", async () => {
    incoming = new Headers({ "x-request-id": "4k7m2x9p" });
    const { logError } = await import("@/lib/api/errors");
    logError("tasks.list", { code: "23505", message: "duplicate key", details: "Key (email)=(a@b.test)" });
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(error).toHaveBeenCalledWith("[api] tasks.list (request 4k7m2x9p)", { code: "23505", message: "duplicate key", hint: undefined });
  });

  it("are still logged outside a request", async () => {
    incoming = null;
    const { logError } = await import("@/lib/api/errors");
    logError("job", new Error("boom"));
    expect(error).toHaveBeenCalledWith("[api] job", expect.any(Error));
  });
});

describe("the code shown to the person", () => {
  const answer = (status: number, url = "http://app.test/api/tasks", id = "4k7m2x9p") =>
    ({ status, url, headers: new Headers({ "x-request-id": id }) }) as Response;
  it("shows when our server failed", () => expect(codeToShow(answer(500), "http://app.test")).toBe("4k7m2x9p"));
  it("stays quiet for success, a refusal, another site and an odd code", () => {
    expect(codeToShow(answer(200), "http://app.test")).toBeNull();
    expect(codeToShow(answer(403), "http://app.test")).toBeNull();
    expect(codeToShow(answer(500, "https://other.test/api/tasks"), "http://app.test")).toBeNull();
    expect(codeToShow(answer(500, undefined, "<b>"), "http://app.test")).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/page-speed/route";
import { readPageSpeed } from "@/lib/page-speed";
import { summarize } from "../../scripts/log-speed.mjs";

const USER = "11111111-1111-4111-8111-111111111111";

describe("what a browser sends", () => {
  it("keeps the measurements, rounded", () => {
    expect(readPageSpeed({ path: "/payments", ttfb: 80.4, lcp: 912.6, cls: 0.01234 })).toEqual({ path: "/payments", ttfb: 80, lcp: 913, cls: 0.012 });
  });

  it("leaves out anything else, so nothing personal or made up reaches the log", () => {
    expect(readPageSpeed({ path: "/payments", lcp: 900, email: "x", inp: "fast", fcp: -1, ttfb: Infinity })).toEqual({ path: "/payments", lcp: 900 });
    for (const bad of [null, "x", {}, { path: "/payments" }, { path: "/a b\n[request]", lcp: 1 }, { path: "https://x.test", lcp: 1 }]) {
      expect(readPageSpeed(bad)).toBeNull();
    }
  });

  it("hides a private link", () => {
    expect(readPageSpeed({ path: "/pay/secret-token", lcp: 5 })?.path).toBe("/pay/[link]");
  });
});

describe("the route", () => {
  const log = vi.spyOn(console, "log");
  beforeEach(() => { log.mockImplementation(() => {}); });
  afterEach(() => { log.mockReset(); });
  const send = (body: string, user?: string) => POST(new Request("http://localhost/api/page-speed", {
    method: "POST", body, headers: { "x-request-id": "4k7m2x9p", ...(user ? { "x-log-user": user } : {}) },
  }));

  it("writes one line", async () => {
    expect((await send(JSON.stringify({ path: "/events", lcp: 700 }), USER)).status).toBe(204);
    expect(log.mock.calls).toEqual([[`[speed] ${JSON.stringify({ id: "4k7m2x9p", user: USER, org: null, path: "/events", lcp: 700 })}`]]);
  });

  it("writes nothing for a stranger or for nonsense", async () => {
    await send(JSON.stringify({ path: "/events", lcp: 700 }));
    await send("not json", USER);
    expect(log).not.toHaveBeenCalled();
  });
});

it("lists the slowest first and counts every member's page as one page", () => {
  const line = (kind: string, entry: object) => `10:00 [${kind}] ${JSON.stringify(entry)}`;
  const { pages, requests } = summarize([
    line("speed", { path: `/roster/${USER}`, lcp: 300 }),
    line("speed", { path: "/roster/22222222-2222-4222-8222-222222222222", lcp: 500 }),
    line("speed", { path: "/events", lcp: 900 }),
    line("request", { method: "GET", path: "/api/tasks", ms: 40 }),
    "[request] {broken", "something else",
  ].join("\n"));
  expect(pages).toEqual([{ name: "/events", times: 1, usual: 900, slow: 900 }, { name: "/roster/[id]", times: 2, usual: 500, slow: 500 }]);
  expect(requests).toEqual([{ name: "GET /api/tasks", times: 1, usual: 40, slow: 40 }]);
});

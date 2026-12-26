import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Group } from "@/lib/mcp/access";
import { connectedAppId, isSafeReturn, returnPlace } from "@/lib/mcp/app-pass";
import { DATASETS, fieldKind, fieldNames } from "@/lib/mcp/catalog";
import { addUp, lookUp, pickGroups, scopesFor } from "@/lib/mcp/read";

vi.mock("@/lib/module-access", () => ({ isModulePathAllowedForUser: vi.fn(async () => true) }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const group = (n: number, role: string, permissions: string[] = []): Group => ({ id: id(n), name: `Group ${n}`, type: "fraternity", timeZone: "America/Chicago", role, memberId: id(100 + n), permissions: new Set(permissions) });
const treasurer = group(1, "treasurer", ["manage_payments", "view_payments", "manage_budget"]);
const plain = group(2, "general_member");

/** Records what the database was asked, and answers with the rows given for each query in turn. */
function fakeReader(...answers: Record<string, unknown>[][]) {
  const asked: { table: string; calls: [string, ...unknown[]][] }[] = [];
  const supabase = {
    from(table: string) {
      const one = { table, calls: [] as [string, ...unknown[]][] };
      const rows = answers[asked.length] ?? [];
      asked.push(one);
      const query: unknown = new Proxy({}, {
        get: (_, method: string) => method === "then"
          ? (done: (v: unknown) => void) => done({ data: rows, error: null, count: rows.length })
          : (...args: unknown[]) => { one.calls.push([method, ...args]); return query; },
      });
      return query;
    },
  };
  return { asked, reader: { supabase: supabase as never, userId: id(9), clientId: "app" } };
}

describe("what can be looked up", () => {
  it("leaves out links that work without signing in, contact details, private notes and payment ids", () => {
    const names = Object.entries(DATASETS).flatMap(([set, d]) => fieldNames(d).map((f) => `${set}.${f}`));
    expect(names.filter((n) => /token|invite|email|phone|birthday|emergency|stripe|plaid|secret|url|receipt|address_line|\.notes$/i.test(n))).toEqual([]);
  });

  it("offers no table with private records", () => {
    const tables = Object.values(DATASETS).flatMap((d) => [d.table, ...Object.values(d.joins ?? {}).map((j) => j.table)]);
    expect(tables.filter((t) => /^(chat|greekmatch|standards|sanction|incident|hardship|message|platform)|injur|waiver|ballot|vote|evaluation|audit|journey/.test(t))).toEqual([]);
  });

  it("knows only listed fields", () => {
    for (const name of ["parent_pay_token", "member.phone", "constructor", "member.constructor", "member.full_name.x", "nope.full_name"]) expect(fieldKind(DATASETS.charges, name)).toBeUndefined();
    expect(fieldKind(DATASETS.charges, "member.full_name")).toBe("text");
  });
});

describe("whose rows show", () => {
  it("gives a treasurer everyone's dues, and a member only their own, with a note", async () => {
    const { reader, asked } = fakeReader([], []);
    const answer = await lookUp(reader, [treasurer, plain], { data: "charges" });
    expect(asked[0].calls).toContainEqual(["in", "org_id", [treasurer.id]]);
    expect(asked[0].calls.some(([m, column]) => m === "in" && column === "member_id")).toBe(false);
    expect(asked[1].calls).toContainEqual(["in", "org_id", [plain.id]]);
    expect(asked[1].calls).toContainEqual(["in", "member_id", [plain.memberId]]);
    expect(answer.notes?.[0]).toContain("Only your own rows are shown for Group 2");
  });

  it("refuses budgets without a finance permission, and says which groups are left out otherwise", async () => {
    await expect(lookUp(fakeReader().reader, [plain], { data: "budgets" })).rejects.toThrow("Your role doesn't let you see \"budgets\" in Group 2.");
    expect((await lookUp(fakeReader([]).reader, [treasurer, plain], { data: "budgets" })).notes).toEqual(["Your role doesn't let you see this in Group 2, so it is left out."]);
  });

  it("hides officers-only trips from members", async () => {
    const { reader, asked } = fakeReader([]);
    await lookUp(reader, [plain], { data: "chapter_trips" });
    expect(asked[0].calls).toContainEqual(["neq", "visibility", "exec_only"]);
  });

  it("shows nothing of one's own where there is no roster entry", () => {
    expect(scopesFor(DATASETS.charges, [{ ...plain, memberId: null }])).toEqual([]);
  });

  it("never reaches outside the person's groups", () => {
    expect(() => pickGroups([], undefined)).toThrow("not an active member");
    expect(() => pickGroups([plain], id(77))).toThrow("You are not in a group called");
    expect(pickGroups([treasurer, plain], "group 1")).toEqual([treasurer]);
    expect(() => pickGroups([treasurer, plain], "group")).toThrow("More than one group matches");
  });
});

describe("questions", () => {
  it("refuses fields, values and data that aren't on the list", async () => {
    const ask = (extra: object) => lookUp(fakeReader().reader, [treasurer], { data: "charges", ...extra });
    await expect(ask({ data: "payments" })).rejects.toThrow("There is no data called");
    await expect(ask({ data: "constructor" })).rejects.toThrow("There is no data called");
    await expect(ask({ fields: ["parent_pay_token"] })).rejects.toThrow("There is no field called");
    await expect(ask({ order_by: "member.full_name" })).rejects.toThrow("can't be sorted");
    await expect(ask({ filters: [{ field: "id),org_id.eq.(x", op: "is", value: "1" }] })).rejects.toThrow("There is no field called");
    await expect(ask({ filters: [{ field: "status", op: "is", value: "owed" }] })).rejects.toThrow("can be: pending, paid");
    await expect(ask({ filters: [{ field: "charged", op: "more_than", value: "lots" }] })).rejects.toThrow("needs a number");
    await expect(ask({ filters: [{ field: "due_date", op: "less_than", value: "next week" }] })).rejects.toThrow("needs a date");
    await expect(ask({ skip: 950, limit: 100 })).rejects.toThrow("Lists stop at 1000 rows");
  });

  it("takes a day on its own as the start of that day where the group is, also after the clocks change", async () => {
    const { reader, asked } = fakeReader([]);
    await lookUp(reader, [plain], { data: "events", filters: [{ field: "starts_at", op: "at_least", value: "2026-09-01" }, { field: "starts_at", op: "less_than", value: "2026-12-01T18:00:00" }] });
    expect(asked[0].calls).toContainEqual(["gte", "starts_at", "2026-09-01T05:00:00.000Z"]);
    expect(asked[0].calls).toContainEqual(["lt", "starts_at", "2026-12-02T00:00:00.000Z"]);
  });

  it("looks for the text as typed, with no wildcards", async () => {
    const { reader, asked } = fakeReader([]);
    await lookUp(reader, [plain], { data: "events", filters: [{ field: "title", op: "contains", value: "50%_off" }] });
    expect(asked[0].calls).toContainEqual(["ilike", "title", "%50\\%\\_off%"]);
  });

  it("shows times on the group's clock and names the group", async () => {
    const { reader } = fakeReader([{ id: id(5), org_id: plain.id, title: "Formal", starts_at: "2026-10-03T23:00:00+00:00" }]);
    expect((await lookUp(reader, [plain], { data: "events", fields: ["title", "starts_at"] })).rows).toEqual([{ group: "Group 2", title: "Formal", starts_at: "2026-10-03 18:00" }]);
  });

  it("keeps the order across groups, with empty values last", async () => {
    const row = (n: number, org: Group, due_date: string | null) => ({ id: id(n), org_id: org.id, due_date });
    const { reader } = fakeReader([row(1, treasurer, "2026-09-01"), row(2, treasurer, null)], [row(3, plain, "2026-10-01")]);
    expect((await lookUp(reader, [treasurer, plain], { data: "charges", fields: ["due_date"], order_by: "due_date", descending: true })).rows.map((r) => r.due_date)).toEqual(["2026-10-01", "2026-09-01", null]);
  });
});

describe("adding up", () => {
  const charge = (n: number, outstanding: number, due_date: string) => ({ id: id(n), org_id: treasurer.id, outstanding, due_date, member: { full_name: n % 2 ? "Ana" : "Ben" } });
  const rows = [charge(1, 0.1, "2026-09-01"), charge(2, 5, "2026-10-01"), charge(3, 0.2, "2026-10-15")];

  it("adds money to the cent and splits it, largest first", async () => {
    expect(await addUp(fakeReader(rows).reader, [treasurer], { data: "charges", sum: ["outstanding"], by: "member.full_name" })).toEqual({
      total: { rows: 3, outstanding: 5.3 },
      split: [{ "member.full_name": "Ben", rows: 1, outstanding: 5 }, { "member.full_name": "Ana", rows: 2, outstanding: 0.3 }],
    });
  });

  it("splits by month in order", async () => {
    expect((await addUp(fakeReader(rows).reader, [treasurer], { data: "charges", by: "due_date", by_month: true })).split).toEqual([{ due_date: "2026-09", rows: 1 }, { due_date: "2026-10", rows: 2 }]);
  });

  it("adds up only numbers", async () => {
    await expect(addUp(fakeReader().reader, [treasurer], { data: "charges", sum: ["status"] })).rejects.toThrow("is not a number");
  });
});

describe("the app's pass", () => {
  const pass = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
  it("is told apart from an ordinary sign-in", () => {
    expect(connectedAppId(pass({ sub: "a", client_id: "app-1", name: "Zoë" }))).toBe("app-1");
    for (const other of [pass({ sub: "a" }), pass({ client_id: "" }), "junk", "", null, undefined]) expect(connectedAppId(other)).toBeNull();
  });

  it("is never sent to a link that runs script", () => {
    for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "not a link"]) expect(isSafeReturn(bad)).toBe(false);
    for (const good of ["https://claude.ai/api/mcp/auth_callback?code=1", "http://localhost:3118/callback", "cursor://x/y"]) expect(isSafeReturn(good)).toBe(true);
  });

  it("goes to a place the person can recognise", () => {
    expect(returnPlace("https://claude.ai/api/mcp/auth_callback")).toBe("claude.ai");
    expect(returnPlace("http://localhost:3118/callback")).toBe("an app on this computer");
    expect(returnPlace("cursor://x/y")).toBe("an app on this device (cursor)");
  });
});

describe("the address apps connect to", () => {
  beforeEach(() => vi.unstubAllEnvs());
  const post = async (headers: Record<string, string> = {}) => (await import("@/app/api/mcp/route")).POST(new Request("https://stage.example/api/mcp", { method: "POST", headers, body: "{}" }));

  it("does not exist unless switched on", async () => {
    vi.stubEnv("MCP_ENABLED", "");
    expect((await post()).status).toBe(404);
  });

  it("sends an app without a pass to the sign-in details, and refuses an ordinary sign-in", async () => {
    vi.stubEnv("MCP_ENABLED", "true");
    const none = await post();
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toBe('Bearer resource_metadata="https://stage.example/.well-known/oauth-protected-resource/api/mcp"');
    const ordinary = await post({ authorization: `Bearer ${Buffer.from("{}").toString("base64url")}.${Buffer.from('{"sub":"a"}').toString("base64url")}.c2ln` });
    expect(ordinary.status).toBe(401);
    expect(ordinary.headers.get("www-authenticate")).toContain("invalid_token");
  });
});

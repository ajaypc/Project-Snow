import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GRANTS_MIGRATION, ROLE_GRANTS } from "./role-grants";
import { PERMISSION_KEYS, PERMISSION_LABELS, ROLE_LABELS, type RoleName } from "@/lib/permissions";

const mock = vi.hoisted(() => {
  const rpc = vi.fn();
  const maybeSingle = vi.fn();
  const getUser = vi.fn();
  const builder = { select: vi.fn(), eq: vi.fn(), not: vi.fn(), maybeSingle };
  const from = vi.fn();
  return { builder, from, getUser, maybeSingle, rpc };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mock.getUser }, from: mock.from, rpc: mock.rpc }),
}));

import { POST as savePosition, PATCH as editPosition } from "@/app/api/positions/route";
import { POST as assign, DELETE as end } from "@/app/api/positions/holders/route";
import { getMemberRole, loadCan, requireAnyPermission, requireEventPermission, requirePermission } from "@/lib/api-org-role";

const ORG = "11111111-1111-4111-8111-111111111111";
const POSITION = "22222222-2222-4222-8222-222222222222";
const MEMBER = "33333333-3333-4333-8333-333333333333";
const HOLDER = "44444444-4444-4444-8444-444444444444";

function as(role: RoleName, status = "active") {
  mock.maybeSingle.mockResolvedValue({ data: { role, status, organizations: { settings: {} } } });
}

function request(method: string, fields: object) {
  return new Request("https://t.test/api/positions", {
    method,
    body: JSON.stringify({ orgId: ORG, ...fields }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
  mock.builder.select.mockReturnValue(mock.builder);
  mock.builder.eq.mockReturnValue(mock.builder);
  mock.builder.not.mockReturnValue(mock.builder);
  mock.from.mockImplementation((table: string) => table === "org_positions"
    ? { select: () => ({ eq: async () => ({ data: [] }) }) }
    : mock.builder);
  mock.rpc.mockResolvedValue({ data: { id: POSITION }, error: null });
  as("president");
});

describe("the names in the app and the database seed", () => {
  const migrations = resolve("supabase/migrations");

  it("contain the same permissions, with the same labels", () => {
    const seed = readFileSync(resolve(migrations, GRANTS_MIGRATION), "utf8");
    const keys = [...seed.matchAll(/^  \('([a-z_]+)', '([^']+)', (?:true|false), (?:true|false)\)/gm)];
    expect(keys.map(([, key]) => key).sort()).toEqual([...PERMISSION_KEYS].sort());
    expect(Object.fromEntries(keys.map(([, key, label]) => [key, label]))).toEqual(PERMISSION_LABELS);
  });

  it("cover the same roles, and grant only permissions that exist", () => {
    expect(Object.keys(ROLE_GRANTS).sort()).toEqual(Object.keys(ROLE_LABELS).sort());
    for (const key of Object.values(ROLE_GRANTS).flat()) expect(PERMISSION_KEYS).toContain(key);
  });

  it("role-grants.ts reads the only migration that changes role grants", () => {
    const changes = /(?:INSERT INTO|UPDATE|DELETE FROM|TRUNCATE)\s+(?:TABLE\s+)?(?:public\.)?role_permissions\b/i;
    const files = readdirSync(migrations).filter((f) => f.endsWith(".sql") && changes.test(readFileSync(resolve(migrations, f), "utf8")));
    expect(files).toEqual([GRANTS_MIGRATION]);
  });
});

describe("permissions through the route", () => {
  it("sends the authorized organization and requested grants to the seat write", async () => {
    const response = await savePosition(request("POST", { title: "House Manager", permissions: ["manage_housing"] }));
    expect(response.status).toBe(201);
    expect(mock.rpc).toHaveBeenCalledWith("save_org_position", expect.objectContaining({
      p_org_id: ORG, p_key: "house_manager", p_permissions: ["manage_housing"],
    }));
  });

  it.each(["advisor", "general_member", "secretary"] as const)("%s cannot edit seats", async (role) => {
    as(role);
    expect((await editPosition(request("PATCH", { positionId: POSITION, title: "New title" }))).status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });

  it.each(["pending_invite", "removed", "suspended"])("does not send writes for %s", async (status) => {
    as("president", status);
    expect((await assign(request("POST", { positionId: POSITION, memberId: MEMBER }))).status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });

  it("passes the advisor's ordinary assignment to the checked write", async () => {
    as("advisor");
    expect((await assign(request("POST", { positionId: POSITION, memberId: MEMBER, replace: false }))).status).toBe(201);
    expect(mock.rpc).toHaveBeenCalledWith("change_org_position_holder", expect.objectContaining({
      p_org_id: ORG, p_position_id: POSITION, p_member_id: MEMBER, p_replace: false,
    }));
  });

  it.each([
    ["You cannot assign or end this position.", "advisor"],
    ["You cannot change your own term.", "president"],
  ] as const)("reports a refusal from the database (%s)", async (message, role) => {
    as(role);
    mock.rpc.mockResolvedValue({ error: { code: "42501", message } });
    const response = await assign(request("POST", { positionId: POSITION, memberId: MEMBER }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: message });
  });

  it("ends a particular term in the selected organization", async () => {
    expect((await end(request("DELETE", { holderId: HOLDER }))).status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith("change_org_position_holder", expect.objectContaining({
      p_org_id: ORG, p_holder_id: HOLDER, p_position_id: null,
    }));
  });
});

describe("shared server checks", () => {
  const client = { rpc: mock.rpc, from: mock.from } as unknown as SupabaseClient;

  it("asks the database for org and event permissions", async () => {
    mock.rpc.mockResolvedValue({ data: true, error: null });
    expect(await requirePermission(client, ORG, "manage_housing")).toBeNull();
    expect(mock.rpc).toHaveBeenCalledWith("has_permission", { p_org_id: ORG, p_permission: "manage_housing" });
    expect(await requireEventPermission(client, POSITION, "scan_tickets")).toBeNull();
    expect(mock.rpc).toHaveBeenCalledWith("has_event_permission", { p_event_id: POSITION, p_permission: "scan_tickets" });
  });

  it("refuses access on false or lookup failure", async () => {
    mock.rpc.mockResolvedValueOnce({ data: false }).mockResolvedValueOnce({ data: null, error: { code: "error" } });
    expect((await requirePermission(client, ORG, "manage_housing"))?.status).toBe(403);
    expect((await requirePermission(client, ORG, "manage_housing"))?.status).toBe(503);
  });

  it("accepts any one of several permissions, and can refuse in its own words", async () => {
    mock.rpc.mockResolvedValue({ data: ["manage_travel"], error: null });
    expect(await requireAnyPermission(client, ORG, ["edit_roster", "manage_travel"])).toBeNull();
    expect(mock.rpc).toHaveBeenCalledWith("effective_permissions", { p_org_id: ORG });
    const refused = await requireAnyPermission(client, ORG, ["edit_roster"], "Only trip organizers can do this.");
    expect(refused?.status).toBe(403);
    expect(await refused?.json()).toEqual({ error: "Only trip organizers can do this." });
    mock.rpc.mockResolvedValue({ data: null, error: { code: "error" } });
    expect((await requireAnyPermission(client, ORG, ["manage_travel"]))?.status).toBe(503);
  });

  it("loadCan answers from the database, and says no to everything when it can't", async () => {
    mock.rpc.mockResolvedValueOnce({ data: ["manage_travel"], error: null });
    const can = await loadCan(client, ORG);
    expect([can("manage_travel"), can("edit_roster")]).toEqual([true, false]);
    mock.rpc.mockResolvedValueOnce({ data: null, error: { code: "error" } });
    expect((await loadCan(client, ORG))("manage_travel")).toBe(false);
  });

  it("filters invited and removed memberships in the legacy role lookup", async () => {
    await getMemberRole(client, "user-1", ORG);
    expect(mock.builder.not).toHaveBeenCalledWith("status", "in", "(removed,pending_invite,suspended)");
  });
});

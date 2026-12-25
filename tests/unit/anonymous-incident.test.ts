import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "./05-fake-supabase";

const ORG = "11111111-1111-4111-8111-111111111111";
let fake: ReturnType<typeof createFakeSupabase>;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (t: string) => fake.client.from(t), auth: { getUser: async () => ({ data: { user: { id: "writer" } } }) } }),
  createServiceClient: async () => fake.client,
}));
const { POST } = await import("@/app/api/incidents/route");
const send = (body: object) => POST(new Request("https://t.test/api/incidents", { method: "POST", body: JSON.stringify({ orgId: ORG, description: " Wet floor ", ...body }) }));

describe("who an incident report says it is from", () => {
  beforeEach(() => { fake = createFakeSupabase({ org_members: [{ org_id: ORG, user_id: "writer", role: "general_member", status: "active" }], incident_reports: [] }); });

  it.each([[{ reportType: "anonymous" }], [{ reportType: "anonymous", isAnonymous: false }], [{ isAnonymous: true }]])("leaves the name out for %o", async (body) => {
    expect((await send(body)).status).toBe(201);
    expect(fake.db.incident_reports[0]).toMatchObject({ reported_by: null, is_anonymous: true, description: "Wet floor" });
  });

  it("keeps it on an ordinary report", async () => {
    await send({ reportType: "general" });
    expect(fake.db.incident_reports[0]).toMatchObject({ reported_by: "writer", is_anonymous: false, description: "Wet floor" });
  });
});

import { NextResponse } from "next/server";
import { z } from "zod";
import { dbError } from "@/lib/api/errors";
import { userRoute, uuid } from "@/lib/api/org-route";
import { isMcpEnabled } from "@/lib/mcp/access";

/** AI apps the signed-in person has connected. `enabled` is false where this deployment has none. */
export const GET = userRoute({}, async ({ supabase }) => {
  if (!isMcpEnabled()) return NextResponse.json({ enabled: false, apps: [] });
  const { data, error } = await supabase.auth.oauth.listGrants();
  if (error) return dbError(error, { where: "oauth.apps.list", fallback: "Couldn't load your connected apps. Try again." });
  return NextResponse.json({
    enabled: true,
    apps: data.map((g) => ({ id: g.client.id, name: g.client.name, since: g.granted_at })),
  });
});

/** Disconnects one. Its pass stops working at once. */
export const DELETE = userRoute({ body: z.object({ id: uuid }) }, async ({ supabase, body }) => {
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId: body.id });
  if (error) return dbError(error, { where: "oauth.apps.disconnect", fallback: "Couldn't disconnect the app. Try again." });
  return NextResponse.json({ ok: true });
});

import { requestOrigin } from "@/lib/auth-providers";
import { isMcpEnabled } from "@/lib/mcp/access";
import { getSupabaseUrlForServer } from "@/lib/supabase/public-config";

export const dynamic = "force-dynamic";

/** Tells an AI app which sign-in service guards `/api/mcp` (RFC 9728). Nothing here is private. */
export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }): Promise<Response> {
  const path = (await params).path?.join("/") ?? "api/mcp";
  if (!isMcpEnabled() || path !== "api/mcp") return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({
    resource: `${requestOrigin(request)}/api/mcp`,
    resource_name: "TouseOS",
    authorization_servers: [`${getSupabaseUrlForServer().replace(/\/$/, "")}/auth/v1`],
    bearer_methods_supported: ["header"],
    scopes_supported: ["email"],
  }, { headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
}

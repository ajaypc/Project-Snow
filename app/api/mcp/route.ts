import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { requestOrigin } from "@/lib/auth-providers";
import { isMcpEnabled, readerFrom } from "@/lib/mcp/access";
import { createMcpServer } from "@/lib/mcp/server";
import { limitPublicRequest, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * The address an AI app connects to (docs/mcp.md). It is outside the usual
 * route helpers because the caller is an app with a pass, not a browser with
 * a cookie. Every query runs as the person who approved the app.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isMcpEnabled()) return Response.json({ error: "Not found" }, { status: 404 });

  const reader = await readerFrom(request);
  if (!reader) {
    const limited = limitPublicRequest(request, "mcp-signed-out", { limit: 60, windowMs: 60_000 });
    if (limited) return limited;
    // Tells the app where to send the person to sign in.
    const where = `${requestOrigin(request)}/.well-known/oauth-protected-resource/api/mcp`;
    const failed = request.headers.has("authorization") ? `error="invalid_token", ` : "";
    return Response.json({ error: "Sign in to TouseOS to continue." }, { status: 401, headers: { "WWW-Authenticate": `Bearer ${failed}resource_metadata="${where}"` } });
  }

  const allowed = rateLimit(`mcp:${reader.userId}`, { limit: 120, windowMs: 60_000 });
  if (!allowed.ok) return Response.json({ error: "Too many questions at once. Try again in a minute." }, { status: 429, headers: { "Retry-After": String(allowed.retryAfterSeconds) } });

  const server = createMcpServer(reader);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 100_000 });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } finally {
    await server.close();
  }
}

/** There is no stream to listen to and no session to end: each question is answered on its own. */
const notAllowed = () => Response.json({ error: "Use POST." }, { status: isMcpEnabled() ? 405 : 404, headers: { Allow: "POST" } });
export { notAllowed as GET, notAllowed as DELETE };

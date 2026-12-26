import { NextResponse } from "next/server";
import { z } from "zod";
import { dbError } from "@/lib/api/errors";
import { userRoute } from "@/lib/api/org-route";
import { isMcpEnabled } from "@/lib/mcp/access";
import { isSafeReturn } from "@/lib/mcp/app-pass";

/** The answer to "let this app read your TouseOS data?". Sends back where the browser goes next. */
export const POST = userRoute(
  { body: z.object({ authorizationId: z.string().min(1).max(200), allow: z.boolean() }) },
  async ({ supabase, body }) => {
    if (!isMcpEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { oauth } = supabase.auth;
    const { data, error } = body.allow
      ? await oauth.approveAuthorization(body.authorizationId, { skipBrowserRedirect: true })
      : await oauth.denyAuthorization(body.authorizationId, { skipBrowserRedirect: true });
    if (error) return dbError(error, { where: "oauth.consent", fallback: "This request has expired. Go back to the app and connect again." });
    if (!isSafeReturn(data.redirect_url)) return NextResponse.json({ error: "This app gave an address we can't open." }, { status: 400 });
    return NextResponse.json({ goTo: data.redirect_url });
  },
);

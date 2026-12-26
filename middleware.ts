import { NextResponse, type NextRequest } from "next/server";
import {
  updateSupabaseSession,
  withSessionCookies,
} from "@/lib/supabase/middleware";
import { safeNextPath } from "@/lib/auth-providers";
import { isModulePathAllowedForUser } from "@/lib/module-access";
import { ACTIVE_ORG_COOKIE } from "@/lib/active-org-cookie";
import { idOrNull, LOG_ORG_HEADER, LOG_USER_HEADER, newRequestId, REQUEST_ID_HEADER } from "@/lib/request-id";

function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/ready") ||
    pathname === "/api/page-speed" ||
    pathname === "/api/journey" ||
    pathname.startsWith("/api/cron") ||
    pathname.startsWith("/api/stripe/webhook") ||
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/api/plaid/webhook") ||
    pathname.startsWith("/api/twilio") ||
    pathname.startsWith("/terms") ||
    pathname.startsWith("/privacy") ||
    pathname.startsWith("/p/") ||
    pathname.startsWith("/pay/") ||
    pathname.startsWith("/join/") ||
    pathname.startsWith("/donate/") ||
    pathname.startsWith("/f/") ||
    pathname.startsWith("/pnm-event/") ||
    pathname.startsWith("/api/forms/share") ||
    pathname.startsWith("/api/payments/parent") ||
    pathname.startsWith("/api/philanthropy/checkout") ||
    pathname.startsWith("/api/join/interest") ||
    pathname.startsWith("/api/forms/responses/public") ||
    pathname.startsWith("/api/events/pnm-invite") ||
    pathname.startsWith("/api/events/pnm-rsvp") ||
    pathname.startsWith("/onboarding") ||
    pathname.startsWith("/design-lab") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.startsWith("/manifest")
  );
}

/** Called by AI apps, which send a pass in a header and no cookie. These check it themselves. */
function isForConnectedApps(pathname: string): boolean {
  return pathname === "/api/mcp" || pathname.startsWith("/.well-known/oauth-protected-resource");
}

/** Gives the request its code, for the log and the response. Replaces anything the browser sent under these names. */
export default async function middleware(request: NextRequest) {
  const id = newRequestId();
  const org = idOrNull(request.nextUrl.searchParams.get("org_id")) ?? idOrNull(request.cookies.get(ACTIVE_ORG_COOKIE)?.value);
  request.headers.set(REQUEST_ID_HEADER, id);
  request.headers.delete(LOG_USER_HEADER);
  if (org) request.headers.set(LOG_ORG_HEADER, org);
  else request.headers.delete(LOG_ORG_HEADER);

  const response = await decide(request);
  response.headers.set(REQUEST_ID_HEADER, id);
  return response;
}

/** The Supabase session decides who is signed in. */
async function decide(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  if (isForConnectedApps(pathname)) return NextResponse.next({ request });

  const { response: supabaseResponse, latestCookies, user, connectedApp } =
    await updateSupabaseSession(request);

  // The database makes such a pass read-only, but some routes here save with
  // the service key after checking who is signed in. So it opens nothing here.
  if (connectedApp) {
    return NextResponse.json({ error: "A connected app can't use TouseOS itself. Sign in with your own account." }, { status: 401 });
  }

  const isAuthRoute =
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/forgot-password");

  if (isAuthRoute && user) {
    const dest = safeNextPath(request.nextUrl.searchParams.get("next"), "/home");
    const redirect = NextResponse.redirect(new URL(dest, request.url));
    return withSessionCookies(redirect, latestCookies);
  }

  if (!isPublicPath(pathname) && !user && pathname.startsWith("/api/")) {
    // A fetch() cannot follow a redirect to a sign-in page; it would get
    // HTML back and fail in confusing ways. Say what happened instead.
    const denied = NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });
    return withSessionCookies(denied, latestCookies);
  }

  if (!isPublicPath(pathname) && !user) {
    // Most people opening a private page already have an account. The sign-in
    // page links to making one, and then goes on to the page they asked for.
    const redirectUrl = new URL("/login", request.url);
    redirectUrl.searchParams.set("next", pathname + request.nextUrl.search);
    const redirect = NextResponse.redirect(redirectUrl);
    return withSessionCookies(redirect, latestCookies);
  }

  // Modules that are switched off (platform-wide or for this user's
  // organizations) are refused here, for pages and API routes alike.
  if (user && !(await isModulePathAllowedForUser(pathname, user.id))) {
    const blocked = pathname.startsWith("/api/")
      ? NextResponse.json({ error: "This feature is not enabled for your organization" }, { status: 403 })
      : NextResponse.redirect(new URL("/home", request.url));
    return withSessionCookies(blocked, latestCookies);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};

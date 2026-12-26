import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { connectedAppId } from "@/lib/mcp/app-pass";
import {
  getSupabaseAnonKeyForServer,
  getSupabaseUrlForServer,
  isSupabaseConfigured,
} from "@/lib/supabase/public-config";
import { LOG_USER_HEADER } from "@/lib/request-id";

type CookieToSet = { name: string; value: string; options?: Record<string, unknown> };

function applyCookies(target: NextResponse, cookiesToSet: CookieToSet[]) {
  for (const { name, value, options } of cookiesToSet) {
    target.cookies.set(name, value, options as Parameters<typeof target.cookies.set>[2]);
  }
}

/**
 * Refreshes the Supabase session and returns a NextResponse with updated auth cookies.
 * Passes through safely when Supabase env vars are not configured (e.g. misconfigured Vercel deploy).
 */
export async function updateSupabaseSession(request: NextRequest): Promise<{
  response: NextResponse;
  latestCookies: CookieToSet[];
  user: User | null;
  /** The cookie holds a connected AI app's pass, not a sign-in to TouseOS. */
  connectedApp: boolean;
}> {
  const url = getSupabaseUrlForServer();
  const anonKey = getSupabaseAnonKeyForServer();

  if (!isSupabaseConfigured() || !url || !anonKey) {
    return {
      response: NextResponse.next({ request }),
      latestCookies: [],
      user: null,
      connectedApp: false,
    };
  }

  let supabaseResponse = NextResponse.next({ request });
  let latestCookies: CookieToSet[] = [];
  let user: User | null = null;
  let connectedApp = false;

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        latestCookies = cookiesToSet;
        supabaseResponse = NextResponse.next({ request });
        applyCookies(supabaseResponse, cookiesToSet);
      },
    },
  });

  try {
    const { data } = await supabase.auth.getUser();
    user = data.user;
    if (user) {
      connectedApp = Boolean(connectedAppId((await supabase.auth.getSession()).data.session?.access_token));
      // For the request log. Headers are copied when the response is made, so make it again.
      request.headers.set(LOG_USER_HEADER, user.id);
      supabaseResponse = NextResponse.next({ request });
      applyCookies(supabaseResponse, latestCookies);
    }
  } catch (error) {
    console.error("[middleware] supabase.auth.getUser failed:", error);
  }

  return { response: supabaseResponse, latestCookies, user, connectedApp };
}

export function withSessionCookies(
  base: NextResponse,
  cookiesToSet: CookieToSet[],
): NextResponse {
  applyCookies(base, cookiesToSet);
  return base;
}

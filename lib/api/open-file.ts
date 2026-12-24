import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/org-route";
import type { createPrivateFileLink } from "@/lib/supabase/private-files";

/** Sends the browser to a private file, so a page can use an ordinary link to a route. */
export function openFile(link: Awaited<ReturnType<typeof createPrivateFileLink>>): Response {
  if (!link.ok) return jsonError(link.error, link.status);
  const response = NextResponse.redirect(link.url, 302);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

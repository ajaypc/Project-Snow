import { loadActiveMembership } from "@/lib/active-org-membership";
import { logError } from "@/lib/api/errors";
import { JOURNEY_DAYS, readJourney } from "@/lib/journey";
import { rateLimit } from "@/lib/rate-limit";
import { idOrNull, LOG_ORG_HEADER, LOG_USER_HEADER } from "@/lib/request-id";
import { createServiceClient } from "@/lib/supabase/server";

const nothing = () => new Response(null, { status: 204 });

/** Saves the steps a browser noted. Signed-in people only. Everyone gets the same empty answer, so it never shows an error. */
export async function POST(request: Request) {
  const user = idOrNull(request.headers.get(LOG_USER_HEADER));
  if (!user || !rateLimit(`journey:${user}`, { limit: 60, windowMs: 60_000 }).ok) return nothing();
  const sent = await request.json().catch(() => null);

  const service = await createServiceClient();
  // The group they are looking at. The cookie only counts if they are in it.
  const group = await loadActiveMembership(service, user, idOrNull(request.headers.get(LOG_ORG_HEADER)));
  const rows = readJourney(sent, { user, org: group?.orgId ?? null });
  if (rows.length === 0) return nothing();

  const { error } = await service.from("user_journey").insert(rows);
  if (error) logError("journey: save failed", error);
  // Now and then, clear what is past its time. No scheduled job needed.
  if (Math.random() < 0.01) {
    const { error: clearing } = await service.from("user_journey").delete().lt("at", new Date(Date.now() - JOURNEY_DAYS * 86_400_000).toISOString());
    if (clearing) logError("journey: clearing old rows failed", clearing);
  }
  return nothing();
}

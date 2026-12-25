import { isPrivate } from "@/lib/journey";
import { readPageSpeed } from "@/lib/page-speed";
import { rateLimit } from "@/lib/rate-limit";
import { idOrNull, isRequestId, LOG_ORG_HEADER, LOG_USER_HEADER, REQUEST_ID_HEADER } from "@/lib/request-id";

/** Writes how fast a page opened to the log. Signed-in people only. Anyone else gets the same answer and no line, so public pages show no error. */
export async function POST(request: Request) {
  const user = idOrNull(request.headers.get(LOG_USER_HEADER));
  if (!user || !rateLimit(`page-speed:${user}`, { limit: 120, windowMs: 60_000 }).ok) return new Response(null, { status: 204 });
  const speed = readPageSpeed(await request.json().catch(() => null));
  if (speed && !isPrivate(speed.path)) {
    const id = request.headers.get(REQUEST_ID_HEADER);
    console.log(`[speed] ${JSON.stringify({
      id: isRequestId(id) ? id : null,
      user,
      org: idOrNull(request.headers.get(LOG_ORG_HEADER)),
      ...speed,
    })}`);
  }
  return new Response(null, { status: 204 });
}

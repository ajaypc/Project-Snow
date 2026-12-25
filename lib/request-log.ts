import { subscribe } from "node:diagnostics_channel";
import type { IncomingMessage, ServerResponse } from "node:http";
import { idOrNull, isRequestId, LOG_ORG_HEADER, LOG_USER_HEADER, pathForLog, REQUEST_ID_HEADER } from "@/lib/request-id";

type Headers = Record<string, string | string[] | undefined>;

/** Who and where, for one line of the log. Ids only: no names, emails or addresses. */
export function requestFacts(url: string, headers: Headers) {
  const path = pathForLog(url);
  return {
    // Incident reports can be anonymous, so nothing may say who sent one, or who was on that page at the time.
    user: /^\/(risk|api\/incidents)(\/|$)/.test(path) ? null : idOrNull(headers[LOG_USER_HEADER]),
    org: idOrNull(headers[LOG_ORG_HEADER]),
    path,
  };
}

const started = new WeakMap<IncomingMessage, { at: number; url: string }>();
const registered = globalThis as { __requestLog?: boolean };

/**
 * One line per finished request, for every page and API route:
 *
 *   [request] {"id":"4k7m2x9p","method":"GET","status":200,"ms":84,"user":"…","org":"…","path":"/api/tasks"}
 *
 * Next has no hook that sees a response's status, so this listens to Node's
 * own server. Pages the browser fetches ahead of a click are left out.
 */
export function startRequestLog(): void {
  if (registered.__requestLog) return;
  registered.__requestLog = true;

  subscribe("http.server.request.start", (message) => {
    const { request } = message as { request: IncomingMessage };
    started.set(request, { at: performance.now(), url: request.url ?? "" });
  });

  subscribe("http.server.response.finish", (message) => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse };
    const start = started.get(request);
    const id = response.getHeader(REQUEST_ID_HEADER);
    if (!start || !isRequestId(id) || request.headers["next-router-prefetch"]) return;
    console.log(`[request] ${JSON.stringify({
      id,
      method: request.method,
      status: response.statusCode,
      ms: Math.round(performance.now() - start.at),
      ...requestFacts(start.url, request.headers),
    })}`);
  });
}

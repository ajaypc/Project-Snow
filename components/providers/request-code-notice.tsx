"use client";

import { useEffect } from "react";
import toast from "react-hot-toast";
import { rememberFailure } from "@/lib/client/last-failure";
import { isRequestId, REQUEST_ID_HEADER } from "@/lib/request-id";

/** The code to show for this answer: only when our own server failed, not when it said no. */
export function codeToShow(res: Response, origin: string): string | null {
  if (res.status < 500) return null;
  if (!res.url.startsWith(`${origin}/api/`)) return null;
  const id = res.headers.get(REQUEST_ID_HEADER);
  return isRequestId(id) ? id : null;
}

/** Loading data, as opposed to saving something. */
export function isLoading([input, init]: Parameters<typeof fetch>): boolean {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  return ["GET", "HEAD"].includes(method.toUpperCase());
}

/**
 * Shows the request's code when the server fails, so the person can pass it
 * on. Over a hundred screens call `fetch` and write their own message, so this
 * watches `fetch` once instead of changing each of them. The answer is passed
 * on untouched.
 */
export function RequestCodeNotice() {
  useEffect(() => {
    const original = window.fetch;
    const watched: typeof window.fetch = async (...args) => {
      const res = await original(...args);
      const code = codeToShow(res, window.location.origin);
      if (code) rememberFailure(code);
      // Something the person did: they get a message, and the code goes with it. One notice at a
      // time. Data a page loads by itself has no message, or an ErrorState that shows the code.
      if (code && !isLoading(args)) toast(`If you ask for help, mention code ${code}.`, { id: "request-code", duration: 12000 });
      return res;
    };
    window.fetch = watched;
    return () => { if (window.fetch === watched) window.fetch = original; };
  }, []);
  return null;
}

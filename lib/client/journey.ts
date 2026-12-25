"use client";

import { isPrivate, MAX_STEPS, pageOf, saveAction, type JourneyStep } from "@/lib/journey";
import { REQUEST_ID_HEADER } from "@/lib/request-id";

type Waiting = Omit<JourneyStep, "ago"> & { at: number };
let waiting: Waiting[] = [];

/** One visit is one browser tab, until it is closed. */
function visit(): string {
  try {
    const kept = sessionStorage.getItem("visit");
    if (kept) return kept;
    const made = crypto.randomUUID();
    sessionStorage.setItem("visit", made);
    return made;
  } catch {
    return "";
  }
}

export function sendJourney() {
  if (waiting.length === 0) return;
  const now = Date.now();
  const steps = waiting.map(({ at, ...step }) => ({ ...step, ago: now - at }));
  waiting = [];
  navigator.sendBeacon?.("/api/journey", new Blob([JSON.stringify({ visit: visit(), steps })], { type: "application/json" }));
}

export function noteStep(step: Omit<Waiting, "at" | "page"> & { at?: number }) {
  const page = pageOf(window.location.pathname);
  if (isPrivate(page)) return;
  waiting.push({ at: Date.now(), ...step, page });
  if (waiting.length >= MAX_STEPS) sendJourney();
}

/** Notes every save the page makes, and passes the request on unchanged. */
export function watchSaves(): () => void {
  const real = window.fetch;
  const watched: typeof fetch = async (input, init) => {
    let action: string | null = null;
    try {
      const request = input instanceof Request ? input : null;
      action = saveAction(init?.method ?? request?.method ?? "GET", request?.url ?? String(input), window.location.href);
    } catch { /* not an address we know: just pass it on */ }
    if (!action) return real(input, init);
    const start = Date.now();
    const done = (status: number, request?: string) => noteStep({ kind: "save", action, status, ms: Date.now() - start, request });
    try {
      const response = await real(input, init);
      done(response.status, response.headers.get(REQUEST_ID_HEADER) ?? undefined);
      return response;
    } catch (error) {
      done(0);
      throw error;
    }
  };
  window.fetch = watched;
  return () => { if (window.fetch === watched) window.fetch = real; };
}

"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReportWebVitals } from "next/web-vitals";
import { SPEED_NAMES, type PageSpeed, type SpeedName } from "@/lib/page-speed";

/**
 * Sends how fast the page opened to our own log, once, when the person leaves
 * it. It covers pages opened by address or reload. Moving between pages with
 * the menu doesn't load a new page, so the browser has nothing to report.
 */
export function PageSpeedReport() {
  const speed = useRef<Omit<PageSpeed, "path">>({});

  // Must stay the same function, or every measurement is reported again.
  const collect = useCallback((metric: { name: string; value: number }) => {
    const name = metric.name.toLowerCase() as SpeedName;
    if (SPEED_NAMES.includes(name)) speed.current[name] = metric.value;
  }, []);
  useReportWebVitals(collect);

  useEffect(() => {
    const path = window.location.pathname;
    let sent = false;
    // The browser's own measuring finishes on the same event, and listens first.
    const send = () => {
      if (sent || document.visibilityState !== "hidden" || Object.keys(speed.current).length === 0) return;
      sent = true;
      navigator.sendBeacon?.("/api/page-speed", new Blob([JSON.stringify({ path, ...speed.current })], { type: "application/json" }));
    };
    document.addEventListener("visibilitychange", send);
    return () => document.removeEventListener("visibilitychange", send);
  }, []);

  return null;
}

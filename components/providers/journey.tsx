"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { noteStep, sendJourney, watchSaves } from "@/lib/client/journey";

/** Records the pages people open and the saves they make. See lib/journey.ts. */
export function JourneyReport() {
  const pathname = usePathname();

  useEffect(() => {
    const stop = watchSaves();
    const timer = window.setInterval(sendJourney, 15_000);
    const leaving = () => { if (document.visibilityState === "hidden") sendJourney(); };
    document.addEventListener("visibilitychange", leaving);
    window.addEventListener("pagehide", sendJourney);
    return () => {
      stop();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", leaving);
      window.removeEventListener("pagehide", sendJourney);
    };
  }, []);

  useEffect(() => { noteStep({ kind: "page" }); }, [pathname]);

  return null;
}

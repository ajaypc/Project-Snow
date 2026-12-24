"use client";

import { useState } from "react";
import { recentFailure } from "@/lib/client/last-failure";

/** Beside "Could not load": the code of the request that failed, for whoever helps them. */
export function FailureCode() {
  // Kept from the first time it shows, or it would go away when the page draws again.
  const [code] = useState(() => recentFailure());
  return code ? <> If you ask for help, mention code {code}.</> : null;
}

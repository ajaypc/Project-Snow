"use client";

import { useState } from "react";
import { Alert, Button } from "@/components/ui";

/** What the app gets, and Allow or Don't allow. */
export function ConsentForm({ authorizationId, appName, place }: { authorizationId: string; appName: string; place: string }) {
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function answer(allow: boolean) {
    setBusy(allow ? "allow" : "deny");
    setProblem(null);
    const res = await fetch("/api/oauth/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ authorizationId, allow }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { goTo?: string; error?: string } | null;
    if (res?.ok && data?.goTo) {
      window.location.assign(data.goTo);
      return; // Stay busy: the page is about to change.
    }
    setProblem(data?.error ?? "Could not reach the server. Try again.");
    setBusy(null);
  }

  return (
    <div className="space-y-5 text-sm text-foreground">
      <div>
        <p className="m-0 font-medium">It will be able to</p>
        <ul className="m-0 mt-1.5 list-disc space-y-1 pl-5 text-muted">
          <li>Read what you can see in your groups, such as members, events, tasks and dues</li>
          <li>Keep doing so until you disconnect it on your profile</li>
        </ul>
      </div>
      <div>
        <p className="m-0 font-medium">It won&apos;t be able to</p>
        <ul className="m-0 mt-1.5 list-disc space-y-1 pl-5 text-muted">
          <li>Change, send or pay for anything</li>
          <li>See your password, private messages or conduct cases</li>
        </ul>
      </div>
      <p className="m-0 text-muted">
        What it reads is shared with the app and the company behind it, and can include other members&apos; names and what they owe. Only allow this if you started it yourself, from an app you trust. After this you go back to {place}.
      </p>
      {problem ? <Alert type="error" title={problem} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" onClick={() => void answer(false)} loading={busy === "deny"} disabled={busy !== null}>Don&apos;t allow</Button>
        <Button onClick={() => void answer(true)} loading={busy === "allow"} disabled={busy !== null} aria-label={`Allow ${appName}`}>Allow</Button>
      </div>
    </div>
  );
}

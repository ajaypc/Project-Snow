"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui";

export function StripeDestinationBanner({
  orgId,
  canManage = false,
}: {
  orgId: string;
  canManage?: boolean;
}) {
  const [status, setStatus] = useState<"unknown" | "connected" | "none">("unknown");

  useEffect(() => {
    fetch(`/api/stripe/connect?org_id=${orgId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setStatus(d.chargesEnabled ? "connected" : "none"); })
      .catch(() => {});
  }, [orgId]);

  // Say nothing until we know: a failed check doesn't mean cards are off.
  if (status !== "none") return null;

  return (
    <Alert
      type="warning"
      title={canManage ? "Members can't pay by card yet" : "You can't pay by card yet"}
      description={
        canManage
          ? "Connect a Stripe account to take card payments. Until then, log cash and checks by hand."
          : "Your treasurer hasn't turned on card payments. Pay them directly and they'll log it."
      }
      action={
        canManage ? (
          <Link href="/settings?tab=integrations" className="text-[13px] font-medium text-foreground underline underline-offset-4">
            Connect Stripe
          </Link>
        ) : undefined
      }
    />
  );
}

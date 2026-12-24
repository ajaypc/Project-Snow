"use client";

import { useState, useEffect, useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Ticket } from "lucide-react";
import { Card, CardHeader, EmptyState } from "@/components/ui";

/** After a failure. Every two seconds would only add to the trouble. */
const RETRY_MS = 15_000;

export function EventRotatingTicket({ eventId }: { eventId: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [revoked, setRevoked] = useState<{ message: string } | null>(null);
  const [memberName, setMemberName] = useState("");
  const [failed, setFailed] = useState(false);
  const [refreshMs, setRefreshMs] = useState(2000);

  const loadTicket = useCallback(async () => {
    const res = await fetch(`/api/events/${eventId}/rotating-ticket`).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res || !data) {
      setFailed(true);
      setRefreshMs(RETRY_MS);
      return;
    }
    if (data.revoked) {
      setRevoked({ message: data.message });
      setToken(null);
      return;
    }
    if (res.ok && data.token) {
      setRevoked(null);
      setToken(data.token);
      setMemberName(data.memberName ?? "");
      setRefreshMs(data.refreshMs ?? 2000);
      setFailed(false);
    } else {
      setFailed(true);
      setRefreshMs(RETRY_MS);
    }
  }, [eventId]);

  useEffect(() => {
    loadTicket();
    const interval = setInterval(loadTicket, refreshMs);
    return () => clearInterval(interval);
  }, [loadTicket, refreshMs]);

  if (revoked) {
    return (
      <Card>
        <CardHeader title="Your ticket" icon={<Ticket size={16} />} />
        <EmptyState
          icon={<Ticket size={20} />}
          title="Ticket not available"
          description={revoked.message}
        />
      </Card>
    );
  }

  // A ticket already on screen has expired by now, so it isn't shown either.
  if (failed) {
    return (
      <Card>
        <CardHeader title="Your ticket" icon={<Ticket size={16} />} />
        <EmptyState
          icon={<Ticket size={20} />}
          title="Couldn't load your ticket"
          description="We'll keep trying. At the door, an officer can check you in by name."
        />
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Your ticket"
        icon={<Ticket size={16} />}
        description="Show this at the door. It changes every few seconds."
      />
      <div className="flex flex-col items-center gap-3 py-2">
        {token ? (
          <>
            <div className="p-3 bg-white rounded-xl">
              <QRCodeSVG value={token} size={180} level="M" includeMargin />
            </div>
            <p className="text-sm font-medium text-foreground">{memberName}</p>
            <p className="text-xs text-muted-foreground text-center max-w-xs">
              A screenshot won&apos;t work, because the code keeps changing.
            </p>
          </>
        ) : (
          <div className="h-48 w-48 rounded-xl bg-surface-2 animate-pulse" />
        )}
      </div>
    </Card>
  );
}

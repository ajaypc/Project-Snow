"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import type { AuditEntry } from "@/lib/audit-log";
import { formatCurrency, formatDateTime } from "@/lib/utils";

/** The chapter's activity log, newest first, back to its first entry. */
export function AuditLogList({ orgId }: { orgId: string }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  const load = useCallback(async (last?: AuditEntry) => {
    setState("loading");
    const query = new URLSearchParams({ org_id: orgId });
    if (last) {
      query.set("before", last.created_at);
      query.set("before_id", last.id);
    }
    try {
      const res = await fetch(`/api/org/audit-log?${query}`);
      if (!res.ok) throw new Error();
      const page = (await res.json()) as { entries: AuditEntry[]; more: boolean };
      setEntries((shown) => (last ? [...shown, ...page.entries] : page.entries));
      setMore(page.more);
      setState("ready");
    } catch {
      setState("failed");
    }
  }, [orgId]);

  useEffect(() => { void load(); }, [load]);

  const retry = () => load(entries[entries.length - 1]);

  return (
    <div>
      {state === "ready" && entries.length === 0 && (
        <p className="text-sm text-muted-foreground py-4">Nothing recorded yet.</p>
      )}
      <ul className="divide-y divide-border">
        {entries.map((entry) => (
          <li key={entry.id} className="flex items-baseline justify-between gap-3 py-2">
            <span className="min-w-0 text-sm text-foreground">
              {entry.label}
              {entry.amount !== null && ` (${formatCurrency(entry.amount)})`}
              <span className="text-muted-foreground"> by {entry.actor ?? "the system"}</span>
            </span>
            <time dateTime={entry.created_at} className="flex-shrink-0 text-xs text-muted-foreground">{formatDateTime(entry.created_at)}</time>
          </li>
        ))}
      </ul>
      {state === "loading" && entries.length === 0 && <p className="text-sm text-muted-foreground py-4">Loading…</p>}
      {state === "failed" && (
        <div role="alert" className="flex items-center gap-3 py-3 text-sm">
          <span>Couldn&apos;t load the activity log.</span>
          <Button size="sm" variant="secondary" onClick={retry}>Try again</Button>
        </div>
      )}
      {more && state !== "failed" && (
        <Button size="sm" variant="secondary" className="mt-3" loading={state === "loading"} onClick={retry}>Show older</Button>
      )}
    </div>
  );
}

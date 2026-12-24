"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import { Card, EmptyState, Skeleton } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency, formatDate } from "@/lib/utils";

interface Row {
  id: string;
  kind: string;
  description: string;
  amount: number | null;
  hours: number | null;
  due_date: string | null;
  status: string;
}

/** What standards asked the signed-in member to do. `quiet` shows nothing when there is nothing. */
export function MyObligations({ orgId, quiet = false }: { orgId: string; quiet?: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void createClient().rpc("my_standards_obligations", { p_org_id: orgId }).then(({ data, error }) => {
      if (!current) return;
      setFailed(Boolean(error));
      setRows((data ?? []) as Row[]);
    });
    return () => { current = false; };
  }, [orgId]);

  if (failed) return <p role="alert" className="text-sm text-muted-foreground">Couldn&apos;t load what you need to complete. Refresh to try again.</p>;
  if (rows === null) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (rows.length === 0) return quiet ? null : <EmptyState title="Nothing to complete" />;

  return (
    <Card padding="none">
      <ul className="m-0 list-none divide-y divide-border p-0" aria-label="What you need to complete">
        {rows.map((o) => (
          <li key={o.id} className="flex items-start gap-3 px-4 py-3">
            {o.status === "open" ? <Circle size={16} className="mt-0.5 text-muted-foreground" aria-hidden /> : <CheckCircle2 size={16} className="mt-0.5 text-green-600" aria-hidden />}
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${o.status === "open" ? "text-foreground" : "line-through text-muted-foreground"}`}>{o.description}</p>
              <p className="text-xs text-muted-foreground">
                {[o.amount ? formatCurrency(Number(o.amount)) : null, o.hours ? `${o.hours} hours` : null, o.due_date ? `due ${formatDate(o.due_date)}` : null, o.status !== "open" ? o.status : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { Heart } from "lucide-react";
import toast from "react-hot-toast";
import { Badge, Button, Card, CardHeader, EmptyState, Input } from "@/components/ui";
import { formatCurrency, formatDate } from "@/lib/utils";

interface HardshipRow {
  id: string;
  org_id: string;
  requested_amount: number | null;
  arrangement: string;
  reason: string;
  status: string;
  created_at: string;
  member_profiles?: { full_name: string; email: string } | null;
}

interface HardshipReviewPanelProps {
  orgId: string | null;
  /** Say so when nobody is waiting, instead of showing nothing. */
  showEmpty?: boolean;
}

export function HardshipReviewPanel({ orgId, showEmpty }: HardshipReviewPanelProps) {
  const [rows, setRows] = useState<HardshipRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [approvedAmounts, setApprovedAmounts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    const res = await fetch(`/api/hardship?org_id=${orgId}`);
    if (res.ok) setRows(await res.json());
    setLoading(false);
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  async function review(id: string, status: "approved" | "denied") {
    if (!orgId) return;
    const res = await fetch("/api/hardship", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        orgId,
        status,
        ...(status === "approved" && approvedAmounts[id]
          ? { approvedAmount: parseFloat(approvedAmounts[id]) }
          : {}),
      }),
    });
    if (res.ok) {
      const result = await res.json().catch(() => null);
      toast.success(status === "approved" ? "Approved" : "Denied");
      if (result?.adjustmentNote) toast(result.adjustmentNote, { duration: 8000 });
      load();
    } else {
      const err = await res.json();
      toast.error(err.error ?? "Couldn't save your decision. Try again.");
    }
  }

  const pending = rows.filter((r) => r.status === "pending");

  if (loading) return null;
  if (pending.length === 0) {
    return showEmpty ? <EmptyState icon={<Heart size={24} />} title="Nobody is waiting for an answer" description="Requests for help with dues show here." /> : null;
  }

  return (
    <Card>
      <CardHeader title="Requests for help with dues" description={`${pending.length} waiting`} />
      <div className="space-y-3">
        {pending.map((r) => (
          <div key={r.id} className="p-3 rounded-lg border border-border space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium text-sm">{r.member_profiles?.full_name ?? "Member"}</p>
                <p className="text-xs text-muted-foreground">{formatDate(r.created_at)} · {r.arrangement}</p>
              </div>
              {r.requested_amount != null && (
                <Badge label={formatCurrency(Number(r.requested_amount))} color="yellow" />
              )}
            </div>
            <p className="text-sm text-muted-foreground line-clamp-3">{r.reason}</p>
            <Input
              label="New amount due ($)"
              type="number"
              placeholder={r.requested_amount != null ? String(r.requested_amount) : "0"}
              value={approvedAmounts[r.id] ?? ""}
              onChange={(e) => setApprovedAmounts({ ...approvedAmounts, [r.id]: e.target.value })}
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => review(r.id, "approved")}>Approve</Button>
              <Button size="sm" variant="secondary" onClick={() => review(r.id, "denied")}>Deny</Button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

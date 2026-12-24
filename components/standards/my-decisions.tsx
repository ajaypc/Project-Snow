"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Textarea } from "@/components/ui";
import { mutate } from "@/lib/client/mutate";
import { createClient } from "@/lib/supabase/client";
import { formatDate } from "@/lib/utils";

export interface Decision {
  id: string;
  case_type: string;
  status: string;
  sanctions: string[];
  resolved_at: string | null;
  appeal_notes: string | null;
  appealed_at: string | null;
  can_appeal: boolean;
}

const TYPE_LABEL: Record<string, string> = { attendance: "Attendance", dues: "Dues", conduct: "Conduct", other: "Other" };

/** Where the case stands, in words for the member. */
export function decisionState(d: Decision): { label: string; color: string; note: string | null } {
  if (d.status === "appealed") return { label: "Appeal sent", color: "orange", note: "A standards officer will review your appeal." };
  if (d.status === "closed") return { label: "Closed", color: "gray", note: d.can_appeal ? "Everything you were asked to do is done. You can still appeal." : null };
  if (d.status === "resolved") return { label: "Decided", color: "green", note: d.appealed_at ? "Your appeal was reviewed and the decision stands." : null };
  return { label: "Reopened", color: "blue", note: "Your case was reopened after your appeal." };
}

/** Standards decisions about the signed-in member, with a way to appeal each one once. */
export function MyDecisions({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<Decision[]>([]);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await createClient().rpc("my_standards_decisions", { p_org_id: orgId });
    setFailed(Boolean(error));
    if (!error) setRows((data ?? []) as Decision[]);
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(caseId: string) {
    setSaving(true);
    const r = await mutate("/api/standards/appeals", { body: { orgId, caseId, reason } }, { success: "Appeal sent" });
    setSaving(false);
    if (r.ok) {
      setOpenId(null);
      setReason("");
    }
    if (r.ok || r.status === 409) await load();
  }

  if (failed) return <p role="alert" className="text-sm text-muted-foreground">Couldn&apos;t load decisions about you. Refresh to try again.</p>;
  if (rows.length === 0) return null;

  return (
    <section className="space-y-2" aria-labelledby="my-decisions">
      <h2 id="my-decisions" className="text-sm font-semibold text-foreground">Decisions about you</h2>
      {rows.map((d) => {
        const state = decisionState(d);
        return (
          <Card key={d.id} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-foreground">{TYPE_LABEL[d.case_type] ?? "Standards"} case</p>
              <Badge label={state.label} color={state.color as "green"} />
              {d.resolved_at && <span className="text-xs text-muted-foreground">{formatDate(d.resolved_at)}</span>}
            </div>
            {d.sanctions.length > 0 && <p className="text-sm text-foreground">Outcome: {d.sanctions.join(", ")}</p>}
            {state.note && <p className="text-sm text-muted-foreground">{state.note}</p>}
            {d.appeal_notes && (
              <div className="rounded-lg bg-surface-2 p-3">
                <p className="text-xs font-medium text-muted-foreground">Your appeal</p>
                <p className="whitespace-pre-wrap text-sm text-foreground">{d.appeal_notes}</p>
              </div>
            )}
            {d.can_appeal && openId !== d.id && (
              <Button size="sm" variant="secondary" onClick={() => { setOpenId(d.id); setReason(""); }}>Appeal this decision</Button>
            )}
            {d.can_appeal && openId === d.id && (
              <div className="space-y-2">
                <Textarea
                  label="Why are you appealing?"
                  placeholder="What happened, and what outcome you are asking for"
                  value={reason}
                  maxLength={4000}
                  onChange={(e) => setReason(e.target.value)}
                  className="min-h-[100px]"
                />
                <p className="text-xs text-muted-foreground">Standards officers will read this. You can appeal a decision once.</p>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => submit(d.id)} disabled={saving || !reason.trim()}>{saving ? "Sending…" : "Send appeal"}</Button>
                  <Button size="sm" variant="secondary" onClick={() => setOpenId(null)} disabled={saving}>Cancel</Button>
                </div>
              </div>
            )}
          </Card>
        );
      })}
    </section>
  );
}

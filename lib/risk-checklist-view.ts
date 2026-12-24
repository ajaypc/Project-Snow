/** What the risk page shows for one checklist: its level, how much is done, and its items. */
import { computeRiskScore, riskLabel, RISK_CHECKLIST_ITEMS } from "@/lib/risk-config";
import { itemBlocker, type ProofKind } from "@/lib/risk-model";

export interface StoredItem {
  key: string;
  label: string;
  required: boolean;
  proof_kind: ProofKind;
  min_people: number;
  done: boolean;
  proof_url?: string | null;
  proof_note?: string | null;
  people?: string[] | null;
  sort_order: number;
}

interface StoredChecklist {
  template_model?: boolean;
  tier?: "low" | "high" | null;
  risk_checklist_items?: StoredItem[];
}

/**
 * Checklists made with an event keep their items in their own table and have a
 * level worked out from the event. Older ones are eight fixed boxes, where the
 * level is how many are ticked.
 */
export function checklistView(checklist: StoredChecklist) {
  if (checklist.template_model) {
    const items = [...(checklist.risk_checklist_items ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((i) => ({ key: i.key, label: i.label, checked: i.required ? itemBlocker({ ...i, proof: i.proof_kind }) === null : i.done, required: i.required }));
    const required = items.filter((i) => i.required);
    const percent = required.length ? Math.round((required.filter((i) => i.checked).length / required.length) * 100) : 100;
    return { ...(checklist.tier === "high" ? { label: "High risk", color: "red" as const } : { label: "Low risk", color: "green" as const }), percent, items };
  }
  const boxes = checklist as Record<string, unknown>;
  const items = RISK_CHECKLIST_ITEMS.map((i) => ({ key: i.key as string, label: i.label, checked: Boolean(boxes[i.key]), required: true }));
  const percent = computeRiskScore(Object.fromEntries(items.map((i) => [i.key, i.checked])));
  return { ...riskLabel(percent), percent, items };
}

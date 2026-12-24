import { describe, expect, it } from "vitest";
import { checklistView, type StoredItem } from "@/lib/risk-checklist-view";

const item = (over: Partial<StoredItem>): StoredItem => ({ key: "venue", label: "Venue confirmed", required: true, proof_kind: "none" as StoredItem["proof_kind"], min_people: 0, done: false, sort_order: 1, ...over });

describe("a checklist on the risk page", () => {
  it("shows the event's own level, not 'High risk' because nobody scored it", () => {
    expect(checklistView({ template_model: true, tier: "low", risk_checklist_items: [item({})] }).label).toBe("Low risk");
    expect(checklistView({ template_model: true, tier: "high", risk_checklist_items: [] }).label).toBe("High risk");
  });
  it("counts the event's own required items", () => {
    const view = checklistView({ template_model: true, tier: "low", risk_checklist_items: [
      item({ key: "food", label: "Food and water", sort_order: 2 }), item({ done: true }), item({ key: "extra", required: false, sort_order: 3 }),
    ] });
    expect(view.percent).toBe(50);
    expect(view.items.map((i) => [i.label, i.checked]).slice(0, 2)).toEqual([["Venue confirmed", true], ["Food and water", false]]);
  });
  it("a ticked item that still needs details is not done", () => {
    expect(checklistView({ template_model: true, risk_checklist_items: [item({ done: true, proof_kind: "note", proof_note: "" })] }).percent).toBe(0);
  });
  it("still reads the older eight-box checklists", () => {
    const old = checklistView({ alcohol_policy: true } as Parameters<typeof checklistView>[0]);
    expect(old.items).toHaveLength(8);
    expect(old.percent).toBeGreaterThan(0);
  });
});

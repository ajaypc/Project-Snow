import { describe, expect, it } from "vitest";
import { plannedSpending } from "@/lib/budget-api";
import { computeBudgetAlerts } from "@/lib/budget-alerts";

const lines = [{ type: "expense", budgeted: 1200 }, { type: "expense", budgeted: 300 }, { type: "income", budgeted: 9000 }];

describe("what a group plans to spend", () => {
  it("is the total the treasurer typed", () => expect(plannedSpending({ total_budget: 8000, budget_lines: lines })).toBe(8000));
  it("falls back to the expense lines when no total was typed", () => {
    expect(plannedSpending({ total_budget: 0, budget_lines: lines })).toBe(1500);
    expect(plannedSpending(null)).toBe(0);
  });
  it("sets off the overspending warning", () => {
    const spent = [{ id: "1", category: "Venue", type: "expense", budgeted: 0, actual: 8500, description: null, budget_id: "b" }] as never;
    expect(computeBudgetAlerts(spent, 8000).map((a) => a.id)).toContain("total-over");
    expect(computeBudgetAlerts(spent).map((a) => a.id)).not.toContain("total-over");
  });
});

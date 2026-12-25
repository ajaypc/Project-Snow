import { describe, expect, it } from "vitest";
import type { Can } from "@/lib/permissions";
import { roleHas } from "./role-grants";
import { canManageStripeConnect, canViewFinancePage, isFinanceOfficerRole } from "@/lib/finance-access";

// What the database grants each role (role_permissions).
describe("role permissions", () => {
  it("a general member cannot touch money, roster edits or mass messaging", () => {
    for (const permission of ["manage_payments", "manage_budget", "edit_roster", "send_mass_texts", "manage_org_settings", "admin"] as const) {
      expect(roleHas("general_member", permission), permission).toBe(false);
    }
  });

  it("an owner and a president can do all of those", () => {
    for (const role of ["owner", "president"]) {
      for (const permission of ["manage_payments", "manage_budget", "edit_roster", "send_mass_texts"] as const) {
        expect(roleHas(role, permission), `${role}:${permission}`).toBe(true);
      }
    }
  });

  it("a treasurer manages payments and budget", () => {
    expect(roleHas("treasurer", "manage_payments")).toBe(true);
    expect(roleHas("treasurer", "manage_budget")).toBe(true);
  });

  it("an unknown role has no permissions", () => {
    expect(roleHas("not_a_role", "view_roster")).toBe(false);
  });
});

describe("finance access", () => {
  const as = (role: string): Can => (permission) => roleHas(role, permission);

  it("limits finance officers to owner, president, vice president, treasurer", () => {
    expect(["owner", "president", "vice_president", "treasurer"].every(isFinanceOfficerRole)).toBe(true);
    expect(["social_chair", "general_member", "advisor", null, undefined, ""].some(isFinanceOfficerRole)).toBe(false);
  });

  it("lets only finance officers and advisors manage the Stripe payout account", () => {
    expect(canManageStripeConnect("treasurer")).toBe(true);
    expect(canManageStripeConnect("advisor")).toBe(true);
    expect(canManageStripeConnect("social_chair")).toBe(false);
    expect(canManageStripeConnect("general_member")).toBe(false);
    expect(canManageStripeConnect(null)).toBe(false);
  });

  it("opens the finance page to anyone holding a money permission, by role or seat", () => {
    expect(canViewFinancePage(as("general_member"))).toBe(false);
    expect(canViewFinancePage(as("not_a_role"))).toBe(false);
    expect(canViewFinancePage(as("treasurer"))).toBe(true);
    expect(canViewFinancePage((permission) => permission === "view_payments")).toBe(true);
  });
});

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Can, Permission, RoleName } from "@/lib/permissions";

const FINANCE_ROLES: RoleName[] = ["owner", "president", "vice_president", "treasurer"];

/** President-level sign-off (e.g. high reimbursement amounts). */
export const EXECUTIVE_APPROVAL_ROLES: RoleName[] = ["owner", "president", "vice_president"];

export function isFinanceOfficerRole(role: string | null | undefined): boolean {
  return FINANCE_ROLES.includes(role as RoleName);
}

/** Any of these opens the finance page, the budget and every reimbursement. */
export const FINANCE_VIEWERS: readonly Permission[] = ["manage_budget", "view_payments", "manage_payments"];

export function canViewFinancePage(can: Can): boolean {
  return FINANCE_VIEWERS.some(can);
}

export function canManageStripeConnect(role: string | null | undefined): boolean {
  return isFinanceOfficerRole(role) || role === "advisor";
}

export async function getFinanceOfficerRole(
  supabase: SupabaseClient,
  userId: string,
  orgId: string,
): Promise<RoleName | null> {
  const { data } = await supabase
    .from("org_members")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .neq("status", "removed")
    .maybeSingle();
  const role = String(data?.role ?? "");
  return isFinanceOfficerRole(role) ? (role as RoleName) : null;
}

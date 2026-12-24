import type { Can } from "@/lib/permissions";

/** Same list as the database's `is_org_officer`. */
export const OFFICER_ROLES: readonly string[] = [
  "owner", "president", "vice_president", "treasurer", "secretary",
  "social_chair", "recruitment_chair", "risk_manager",
  "philanthropy_chair", "alumni_chair", "nme_chair",
  "standards_chair", "pr_chair", "advisor",
  "captain", "co_captain", "coach", "travel_coordinator",
  "equipment_manager", "safety_officer",
];

/** Maintenance requests: any officer, or whoever manages housing (migration 221). */
export function canUpdateMaintenance(role: string, can: Can): boolean {
  return OFFICER_ROLES.includes(role) || can("manage_housing");
}

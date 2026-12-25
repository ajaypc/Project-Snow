import type { RoleName } from "@/lib/permissions";

/**
 * People who can sign in to a group without being members of it. They don't
 * owe dues, sign player waivers or get a big or little unless someone picks
 * them by hand.
 */
export const SUPPORTER_ROLES: readonly RoleName[] = ["advisor", "alumni", "parent", "university_admin", "campus_rec_admin"];

export function isSupporter(role: string | null | undefined): boolean {
  return (SUPPORTER_ROLES as readonly string[]).includes(String(role ?? ""));
}

/** Someone who may take the field: every member of the team except the coach. */
export function isPlayer(role: string | null | undefined): boolean {
  return !isSupporter(role) && role !== "coach";
}

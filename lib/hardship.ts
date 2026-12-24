/**
 * Who may read and decide requests for help with dues, besides the person who
 * asked. Fewer people than hold manage_payments, because the requests are
 * private. Matches the hardship_select policy in migration 075.
 */
export const HARDSHIP_REVIEWER_ROLES: readonly string[] = ["owner", "president", "treasurer"];

export const canReviewHardship = (role: unknown) => HARDSHIP_REVIEWER_ROLES.includes(String(role));

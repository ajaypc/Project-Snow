import type { Permission } from "@/lib/permissions";

/** Any of these opens a reimbursement receipt. The person who asked can open their own. */
export const RECEIPT_VIEWERS: readonly Permission[] = ["view_payments", "manage_budget"];

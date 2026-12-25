/** Codes whose plain reading would puzzle someone. The rest read well as they are: "payment_refunded". */
const LABELS: Record<string, string> = {
  approved: "Approved",
  stage_changed: "Recruit moved to another stage",
  risk_approval: "Event risk form reviewed",
  approval_withdrawn: "Event approval withdrawn",
  blueprint_applied: "Starter setup applied",
  mass_sms_sent: "Group text sent",
  twilio_test_sms: "Test text sent",
  task_sms_sent: "Task text sent",
  alumni_csv_import: "Alumni imported from a file",
  pnm_event_rsvp: "Recruit answered an event invite",
  pnm_profile_enriched: "Recruit profile filled in",
  platform_impersonate_start: "TouseOS support opened this chapter",
  stripe_connect_account_created: "Stripe account connected",
  stripe_connect_synced: "Stripe account checked",
};

/** "payment_refunded" -> "Payment refunded" */
export function auditActionLabel(action: string): string {
  const words = LABELS[action] ?? action.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What it was worth, in dollars. A payment made through Stripe is recorded in cents. */
export function auditAmount(action: string, metadata: unknown): number | null {
  const amount = (metadata as { amount?: unknown } | null)?.amount;
  if (typeof amount !== "number") return null;
  return action === "payment_received" ? amount / 100 : amount;
}

export interface AuditEntry {
  id: string;
  label: string;
  /** Null when no person did it, such as a payment confirmed by Stripe. */
  actor: string | null;
  amount: number | null;
  created_at: string;
}

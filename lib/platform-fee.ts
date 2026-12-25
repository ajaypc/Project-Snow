const DEFAULT_PLATFORM_FEE_PERCENT = 0.25;

/**
 * TouseOS's share of each card payment, in percent
 * (PLATFORM_STRIPE_APPLICATION_FEE_PERCENT). Server only: the browser can't
 * read the setting. Both the charge (lib/stripe.ts) and every page that states
 * the fee use this, so they can't disagree.
 */
export function platformFeePercent(): number {
  const raw = process.env.PLATFORM_STRIPE_APPLICATION_FEE_PERCENT;
  if (raw === undefined || raw.trim() === "") return DEFAULT_PLATFORM_FEE_PERCENT;
  const percent = Number(raw);
  if (!Number.isFinite(percent) || percent < 0) return DEFAULT_PLATFORM_FEE_PERCENT;
  return percent;
}

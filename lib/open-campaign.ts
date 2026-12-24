import type { SupabaseClient } from "@supabase/supabase-js";
import { campaignStatus } from "@/lib/status";

export interface OpenCampaign { title: string; slug: string }

/**
 * Another campaign of the same chapter that takes donations today, for a donor
 * whose campaign has closed. The one ending soonest comes first.
 */
export async function findOpenCampaign(
  supabase: SupabaseClient,
  orgId: string,
  exceptId: string,
  timeZone?: string,
): Promise<OpenCampaign | null> {
  const { data } = await supabase
    .from("philanthropy_campaigns")
    .select("id, title, public_page_slug, start_date, end_date, is_active")
    .eq("org_id", orgId)
    .eq("is_active", true);
  const open = (data ?? [])
    .filter((c) => c.id !== exceptId && c.public_page_slug && campaignStatus(c, timeZone) === "active")
    .sort((a, b) => String(a.end_date ?? "9999").localeCompare(String(b.end_date ?? "9999")));
  return open[0] ? { title: String(open[0].title), slug: String(open[0].public_page_slug) } : null;
}

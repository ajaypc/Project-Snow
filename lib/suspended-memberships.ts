import type { SupabaseClient } from "@supabase/supabase-js";

export interface SuspendedChapter { org_id: string; org_name: string }

/** Chapters the signed-in person is suspended from. Their membership row is hidden from them, so ask the database. */
export async function loadSuspendedChapters(supabase: SupabaseClient): Promise<SuspendedChapter[]> {
  const { data, error } = await supabase.rpc("my_suspended_memberships");
  if (error) console.error("[suspended-memberships]", error.message);
  return !error && Array.isArray(data) ? (data as SuspendedChapter[]) : [];
}

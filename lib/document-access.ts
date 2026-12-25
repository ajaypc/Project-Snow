import type { SupabaseClient } from "@supabase/supabase-js";
import { isDashboardOfficer } from "@/lib/dashboard-roles";
import type { Can, RoleName } from "@/lib/permissions";

/** Private documents also open for officer roles, which no single permission covers. */
export function canViewDocument(
  can: Can,
  role: RoleName,
  isPrivate: boolean,
): boolean {
  if (!can("view_documents")) return false;
  if (!isPrivate) return true;
  return isDashboardOfficer(role) || can("manage_documents");
}

/** Signed download URL for org documents bucket (1 hour). */
export async function createDocumentSignedUrl(
  supabase: SupabaseClient,
  storagePath: string,
  expiresInSeconds = 3600,
): Promise<{ url: string } | { error: string }> {
  const { data, error } = await supabase.storage
    .from("documents")
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return { error: error?.message ?? "Could not create download link" };
  }
  return { url: data.signedUrl };
}

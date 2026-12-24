import type { SupabaseClient } from "@supabase/supabase-js";
import { isPlatformAdminUser } from "@/lib/platform-admin";

export async function requirePlatformAdmin(
  supabase: SupabaseClient,
): Promise<{ ok: true; email: string } | { ok: false; status: number; error: string }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) {
    return { ok: false, status: 401, error: "Your session has ended. Sign in again." };
  }
  // The allowlist is by email, so the address must be one the user has proven they own.
  if (!isPlatformAdminUser(user)) {
    return { ok: false, status: 403, error: "You don't have permission to do this." };
  }
  return { ok: true, email: user.email };
}

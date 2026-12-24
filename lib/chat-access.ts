import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCan } from "@/lib/api-org-role";
import type { Can, Permission } from "@/lib/permissions";

/**
 * Chat and message access through the shared permission system: a person's
 * role plus every seat they hold (has_permission / effective_permissions in
 * the database). Always pass the signed-in person's client.
 */

/** Any of these lets someone moderate chats (hide, pin, clear, time out, manage rooms). */
export const CHAT_MODERATION_PERMISSIONS: readonly Permission[] = ["send_mass_texts", "manage_events", "manage_org_settings"];

export function canModerateWith(can: Can): boolean {
  return CHAT_MODERATION_PERMISSIONS.some(can);
}

export async function canModerateChats(supabase: SupabaseClient, orgId: string): Promise<boolean> {
  return CHAT_MODERATION_PERMISSIONS.some(await loadCan(supabase, orgId));
}

export function canPostInRoom(params: {
  canModerate: boolean;
  announcementsOnly: boolean;
  isReply: boolean;
}): boolean {
  if (params.isReply) return true;
  if (!params.announcementsOnly) return true;
  return params.canModerate;
}

export async function ensureRoomMember(
  supabase: SupabaseClient,
  roomId: string,
  userId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("chat_room_members")
    .select("id, timeout_until")
    .eq("room_id", roomId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return false;
  if (data.timeout_until && new Date(String(data.timeout_until)) > new Date()) {
    return false;
  }
  return true;
}

export function dmUserPair(a: string, b: string): string[] {
  return [a, b].sort();
}

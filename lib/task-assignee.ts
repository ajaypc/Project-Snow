import type { SupabaseClient } from "@supabase/supabase-js";

export interface ResolvedAssignee {
  userId: string | null;
  memberId: string | null;
  assigneeName: string;
}

type MemberRow = { id: unknown; user_id?: unknown; full_name?: unknown };

export function toAssignee(member: MemberRow): ResolvedAssignee {
  return {
    userId: member.user_id ? String(member.user_id) : null,
    memberId: String(member.id),
    assigneeName: String(member.full_name ?? ""),
  };
}

/**
 * Members for typed names. Use member ids when you have them: names repeat.
 * A name must match exactly, or be the start of exactly one member's name
 * ("Jake" when there is one Jake). Otherwise the task keeps the name as typed
 * and is linked to nobody.
 */
export async function resolveAssignees(
  supabase: SupabaseClient,
  orgId: string,
  names: string[],
): Promise<ResolvedAssignee[]> {
  const trimmed = names.map((n) => n.trim()).filter(Boolean);
  if (!trimmed.length) return [];

  const { data } = await supabase
    .from("member_profiles")
    .select("id, user_id, full_name, preferred_name")
    .eq("org_id", orgId);
  const members = (data ?? []).filter((m) => m.user_id);

  return trimmed.map((name) => {
    const wanted = name.toLowerCase();
    const matches = (test: (known: string) => boolean) =>
      members.filter((m) => [m.full_name, m.preferred_name].some((known) => test(String(known ?? "").trim().toLowerCase())));
    const exact = matches((known) => known === wanted);
    const found = exact.length ? exact : matches((known) => known.startsWith(`${wanted} `));
    return found.length === 1 ? toAssignee(found[0]) : { userId: null, memberId: null, assigneeName: name };
  });
}

export async function syncTaskAssignees(
  supabase: SupabaseClient,
  taskId: string,
  assignees: ResolvedAssignee[],
) {
  await supabase.from("task_assignees").delete().eq("task_id", taskId);

  const rows = assignees
    .filter((a) => a.userId)
    .map((a) => ({
      task_id: taskId,
      user_id: a.userId!,
      member_id: a.memberId,
      assignee_name: a.assigneeName,
    }));

  if (rows.length) {
    await supabase.from("task_assignees").insert(rows);
  }

  const primary = assignees[0];
  if (primary) {
    await supabase.from("tasks").update({
      assignee_name: assignees.length > 1
        ? `${primary.assigneeName} +${assignees.length - 1} more`
        : primary.assigneeName,
      assigned_to: primary.userId,
    }).eq("id", taskId);
  }
}

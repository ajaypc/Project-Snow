import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isRepeatAward } from "@/lib/attendance-points";
import { logActivity } from "@/lib/activity";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/server";
import { loadCan } from "@/lib/api-org-role";
import { createNotification } from "@/lib/notifications";
import { TASK_REWARD_REFUSED, TASK_REWARD_SETTERS } from "@/lib/point-access";
import { resolveAssignees, syncTaskAssignees, toAssignee, type ResolvedAssignee } from "@/lib/task-assignee";
import { notifyTaskAssigneesViaSms } from "@/lib/task-sms";

import { insertTaskRow, updateTaskRow } from "@/lib/tasks-db";
import { loadPositionTitles, resolvePositionAssignee } from "@/lib/positions-db";
import { positionTitleForKey } from "@/lib/positions";
import { logError } from "@/lib/api/errors";

/** Texting assignees costs money and reaches phones, so it needs the mass-text permission. */
async function maySendTaskSms(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string) {
  return (await loadCan(supabase, orgId))("send_mass_texts");
}

/** What a request may set directly; everything else is worked out here. */
const EDITABLE_FIELDS = [
  "title", "description", "priority", "due_date", "tags", "attachment_urls",
  "point_reward", "point_reward_recipient", "point_reward_open", "custom_reward_text",
] as const;

function parsePositionKey(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const key = String(value);
  return /^[a-z0-9_]{1,48}$/.test(key) ? key : undefined;
}

async function awardTaskPointReward(
  supabase: Awaited<ReturnType<typeof createClient>>,
  opts: {
    orgId: string;
    taskId: string;
    taskTitle: string;
    reward: number;
    recipientMode: string;
    actorUserId: string;
  },
) {
  const memberIds: string[] = [];
  if (opts.recipientMode === "assignees") {
    const { data: assignees } = await supabase
      .from("task_assignees")
      .select("member_id")
      .eq("task_id", opts.taskId);
    for (const row of assignees ?? []) {
      if (row.member_id) memberIds.push(String(row.member_id));
    }
  } else {
    const { data: member } = await supabase
      .from("member_profiles")
      .select("id")
      .eq("org_id", opts.orgId)
      .eq("user_id", opts.actorUserId)
      .maybeSingle();
    if (member?.id) memberIds.push(String(member.id));
  }

  for (const memberId of [...new Set(memberIds)]) {
    const { error } = await supabase.from("member_point_entries").insert({
      org_id: opts.orgId,
      member_id: memberId,
      points: opts.reward,
      reason: `Completed task: ${opts.taskTitle}`,
      entry_type: "earned",
      created_by: opts.actorUserId,
      task_id: opts.taskId,
    });
    // Finishing a reopened task again pays nothing more.
    if (error && !isRepeatAward(error)) logError("tasks: points not awarded", error);
  }
}

async function maySetTaskReward(supabase: SupabaseClient, orgId: string): Promise<boolean> {
  return TASK_REWARD_SETTERS.some(await loadCan(supabase, orgId));
}

function normalizeAssigneeNames(body: Record<string, unknown>): string[] {
  if (Array.isArray(body.assigneeNames)) {
    return body.assigneeNames.map((n) => String(n).trim()).filter(Boolean);
  }
  if (body.assigneeName) {
    return [String(body.assigneeName).trim()].filter(Boolean);
  }
  return [];
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .eq("org_id", orgId)
    .neq("status", "cancelled")
    .order("priority")
    .order("due_date", { ascending: true, nullsFirst: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const taskIds = (data ?? []).map((t) => t.id);
  const assigneeMap: Record<string, Array<{ user_id: string; assignee_name: string | null; member_id: string | null }>> = {};

  if (taskIds.length > 0) {
    const { data: assignees } = await supabase
      .from("task_assignees")
      .select("task_id, user_id, assignee_name, member_id")
      .in("task_id", taskIds);
    for (const row of assignees ?? []) {
      const tid = String(row.task_id);
      if (!assigneeMap[tid]) assigneeMap[tid] = [];
      assigneeMap[tid].push(row as { user_id: string; assignee_name: string | null; member_id: string | null });
    }
  }

  const positionTitles = await loadPositionTitles(
    supabase,
    orgId,
    (data ?? []).map((t) => String(t.assigned_position ?? "")),
  );
  const enriched = (data ?? []).map((t) => ({
    ...t,
    assignees: assigneeMap[t.id] ?? [],
    position_title: t.assigned_position ? positionTitleForKey(String(t.assigned_position), positionTitles) : null,
  }));

  return NextResponse.json(enriched);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const body = await request.json();
  const {
    orgId,
    title,
    description,
    priority,
    dueDate,
    tags,
    isRecurring,
    assigneeMemberIds,
    notifyViaSms,
    pointReward,
    pointRewardRecipient,
    pointRewardOpen,
    customRewardText,
  } = body;
  if (!orgId || !title?.trim()) {
    return NextResponse.json({ error: "orgId and title required" }, { status: 400 });
  }

  if (Number(pointReward) > 0 && !(await maySetTaskReward(supabase, orgId))) {
    return NextResponse.json({ error: TASK_REWARD_REFUSED }, { status: 403 });
  }

  const memberIds: string[] = Array.isArray(assigneeMemberIds)
    ? assigneeMemberIds.map(String)
    : [];

  let resolved: ResolvedAssignee[];
  if (memberIds.length > 0) {
    const { data: mems } = await supabase
      .from("member_profiles")
      .select("id, full_name, user_id")
      .eq("org_id", orgId)
      .in("id", memberIds);
    resolved = (mems ?? []).map(toAssignee);
  } else {
    resolved = await resolveAssignees(supabase, orgId, normalizeAssigneeNames(body));
  }

  // Assigned to a position: its current holder does it (and the task moves
  // when the position changes hands).
  const positionKey = parsePositionKey(body.assignedPosition);
  if (positionKey) {
    const { position, assignee } = await resolvePositionAssignee(supabase, orgId, positionKey);
    if (!position) return NextResponse.json({ error: "That position doesn't exist" }, { status: 400 });
    resolved = assignee ? [assignee] : [];
  }
  const primary = resolved[0];

  const insertPayload: Record<string, unknown> = {
    org_id: orgId,
    created_by: user.id,
    title: title.trim(),
    description: description || null,
    priority: priority ?? "medium",
    due_date: dueDate || null,
    assignee_name: primary
      ? (resolved.length > 1 ? `${primary.assigneeName} +${resolved.length - 1} more` : primary.assigneeName)
      : null,
    assigned_to: primary?.userId ?? null,
    status: "todo",
    tags: tags ?? [],
  };
  if (positionKey) insertPayload.assigned_position = positionKey;

  if (isRecurring !== undefined) {
    insertPayload.is_recurring = Boolean(isRecurring);
  }
  if (pointReward !== undefined) {
    insertPayload.point_reward = Math.max(0, Number(pointReward) || 0);
  }
  if (pointRewardRecipient === "assignees" || pointRewardRecipient === "completer") {
    insertPayload.point_reward_recipient = pointRewardRecipient;
  }
  if (pointRewardOpen !== undefined) {
    insertPayload.point_reward_open = Boolean(pointRewardOpen);
  }
  if (customRewardText !== undefined) {
    insertPayload.custom_reward_text = customRewardText ? String(customRewardText).trim() : null;
  }

  const { data, error } = await insertTaskRow(supabase, insertPayload);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (resolved.length) {
    await syncTaskAssignees(supabase, data.id, resolved);
    const service = await createServiceClient();
    for (const assignee of resolved) {
      if (!assignee.userId) continue;
      await createNotification(service, {
        userId: assignee.userId,
        orgId,
        type: "task_due",
        title: "New task assigned",
        body: data.title,
        link: "/tasks",
      });
    }
  }

  let sms: Awaited<ReturnType<typeof notifyTaskAssigneesViaSms>> | undefined;
  if (notifyViaSms && (resolved.length > 0 || memberIds.length > 0) && (await maySendTaskSms(supabase, orgId))) {
    sms = await notifyTaskAssigneesViaSms(supabase, {
      orgId,
      taskId: data.id,
      title: data.title,
      dueDate: data.due_date,
      priority: data.priority,
      actorId: user.id,
      memberIds: memberIds.length ? memberIds : resolved.map((r) => r.memberId).filter(Boolean) as string[],
      userIds: resolved.map((r) => r.userId).filter(Boolean) as string[],
    });
  }

  const { data: full } = await supabase.from("tasks").select("*").eq("id", data.id).single();
  const { data: assignees } = await supabase
    .from("task_assignees")
    .select("task_id, user_id, assignee_name, member_id")
    .eq("task_id", data.id);

  return NextResponse.json({ ...full, assignees: assignees ?? [], sms }, { status: 201 });
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const body = await request.json();
  const {
    id,
    status,
    assignee_name: requestedName,
    assigneeNames: requestedNames,
    assigneeMemberIds: requestedMemberIds,
    org_id: _ignoredOrgId,
    notifyViaSms,
    is_recurring: isRecurringSnake,
    isRecurring: isRecurringCamel,
    assignedPosition: requestedPosition,
    ...rest
  } = body;
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const { data: existing } = await supabase
    .from("tasks")
    .select("org_id, title, due_date, priority, status, assigned_position, point_reward, point_reward_recipient, point_reward_open")
    .eq("id", id)
    .single();
  if (!existing) return NextResponse.json({ error: "We couldn't find that task." }, { status: 404 });

  // The chapter is the task's own, never one named by the browser.
  const orgId = String(existing.org_id);

  // Only the task's creator and people who manage tasks choose who does it. The
  // edit form always sends the assignees along, so sending the same ones is fine.
  let reassigns = [requestedPosition, requestedMemberIds, requestedNames, requestedName].some((v) => v !== undefined);
  if (reassigns) {
    const { data: mayAssign, error: assignError } = await supabase.rpc("can_assign_task", { p_task_id: id });
    if (assignError) return NextResponse.json({ error: "Couldn't check your access. Try again." }, { status: 503 });
    if (mayAssign !== true) {
      const { data: current } = await supabase.from("task_assignees").select("member_id").eq("task_id", id);
      const ids = (list: unknown[]) => list.map(String).sort().join();
      const same = requestedNames === undefined && requestedName === undefined
        && (requestedPosition === undefined || (requestedPosition || null) === (existing.assigned_position ?? null))
        && (requestedMemberIds === undefined
          || (Array.isArray(requestedMemberIds) && ids(requestedMemberIds) === ids((current ?? []).map((a) => a.member_id))));
      if (!same) {
        return NextResponse.json({ error: "Only the person who created this task, or someone who manages tasks, can reassign it." }, { status: 403 });
      }
      reassigns = false;
    }
  }
  const assignedPosition = reassigns ? requestedPosition : undefined;
  const assigneeMemberIds = reassigns ? requestedMemberIds : undefined;
  const assigneeNames = reassigns ? requestedNames : undefined;
  const assigneeName = reassigns ? requestedName : undefined;

  const updates: Record<string, unknown> = {};
  for (const field of EDITABLE_FIELDS) if (rest[field] !== undefined) updates[field] = rest[field];
  if (rest.pointReward !== undefined) {
    updates.point_reward = Math.max(0, Number(rest.pointReward) || 0);
  }
  if (rest.pointRewardRecipient === "assignees" || rest.pointRewardRecipient === "completer") {
    updates.point_reward_recipient = rest.pointRewardRecipient;
  }
  if (rest.pointRewardOpen !== undefined) {
    updates.point_reward_open = Boolean(rest.pointRewardOpen);
  }
  if (rest.customRewardText !== undefined) {
    updates.custom_reward_text = rest.customRewardText ? String(rest.customRewardText).trim() : null;
  }
  const before = { point_reward: existing.point_reward ?? 0, point_reward_recipient: existing.point_reward_recipient ?? "completer", point_reward_open: existing.point_reward_open ?? false };
  const after = { ...before, ...updates };
  const changesReward = Math.max(Number(before.point_reward), Number(after.point_reward)) > 0
    && (Object.keys(before) as Array<keyof typeof before>).some((key) => after[key] !== before[key]);
  if (changesReward && !(await maySetTaskReward(supabase, existing.org_id))) {
    return NextResponse.json({ error: TASK_REWARD_REFUSED }, { status: 403 });
  }
  if (status) {
    updates.status = status;
    if (status === "done") {
      updates.completed_at = new Date().toISOString();
      updates.completed_by = user.id;
    } else {
      updates.completed_at = null;
      updates.completed_by = null;
    }
  }
  const recurring = isRecurringSnake ?? isRecurringCamel;
  if (recurring !== undefined) {
    updates.is_recurring = Boolean(recurring);
  }

  const namesToSync =
    assigneeNames !== undefined
      ? (assigneeNames as string[]).map((n) => String(n).trim()).filter(Boolean)
      : assigneeName !== undefined
        ? [String(assigneeName).trim()].filter(Boolean)
        : null;

  let resolvedMemberIds: string[] = [];
  const positionKey = parsePositionKey(assignedPosition);
  if (assignedPosition !== undefined && positionKey === undefined) {
    return NextResponse.json({ error: "Invalid position" }, { status: 400 });
  }

  if (positionKey) {
    const { position, assignee } = await resolvePositionAssignee(supabase, orgId, positionKey);
    if (!position) return NextResponse.json({ error: "That position doesn't exist" }, { status: 400 });
    updates.assigned_position = positionKey;
    if (assignee) {
      await syncTaskAssignees(supabase, id, [assignee]);
      updates.assigned_to = assignee.userId;
      updates.assignee_name = assignee.assigneeName;
      if (assignee.memberId) resolvedMemberIds = [assignee.memberId];
    } else {
      await syncTaskAssignees(supabase, id, []);
      updates.assigned_to = null;
      updates.assignee_name = null;
    }
  } else if (Array.isArray(assigneeMemberIds)) {
    const { data: mems } = await supabase
      .from("member_profiles")
      .select("id, full_name, user_id")
      .eq("org_id", orgId)
      .in("id", assigneeMemberIds);
    resolvedMemberIds = (mems ?? []).map((m) => String(m.id));
    const resolved = (mems ?? []).map(toAssignee);
    await syncTaskAssignees(supabase, id, resolved);
    if (resolved.length === 0) {
      updates.assigned_to = null;
      updates.assignee_name = null;
    }
  } else if (namesToSync !== null) {
    const resolved = await resolveAssignees(supabase, orgId, namesToSync);
    await syncTaskAssignees(supabase, id, resolved);
    resolvedMemberIds = resolved.map((r) => r.memberId).filter(Boolean) as string[];
    if (resolved.length) {
      updates.assignee_name = resolved.length > 1
        ? `${resolved[0].assigneeName} +${resolved.length - 1} more`
        : resolved[0].assigneeName;
      updates.assigned_to = resolved[0].userId;
    } else {
      updates.assignee_name = null;
      updates.assigned_to = null;
    }
  }

  if (positionKey === null) updates.assigned_position = null;

  const { data, error } = await updateTaskRow(supabase, id, updates);
  if (error?.code === "PGRST116" || error?.code === "42501") {
    return NextResponse.json({ error: "You can only change tasks you created or that are assigned to you." }, { status: 403 });
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (status && status !== existing.status && orgId) {
    await logActivity(supabase, {
      orgId: String(orgId),
      actorId: user.id,
      entityType: "task",
      entityId: id,
      action: `status_${String(status)}`.replace(/[^a-z_]/g, "_"),
      summary: status === "done" ? "completed the task" : `moved it to ${String(status).replace(/_/g, " ")}`,
    });
  }

  const reward = Number(updates.point_reward ?? existing.point_reward ?? 0);
  const recipientMode = String(
    updates.point_reward_recipient ?? existing.point_reward_recipient ?? "completer",
  );
  if (status === "done" && existing.status !== "done" && reward > 0) {
    // Point entries are officer-write; the reward for finishing a task is
    // recorded by the server.
    await awardTaskPointReward(await createServiceClient(), {
      orgId: existing.org_id,
      taskId: id,
      taskTitle: String(existing.title),
      reward,
      recipientMode,
      actorUserId: user.id,
    });
  }

  let sms: Awaited<ReturnType<typeof notifyTaskAssigneesViaSms>> | undefined;
  if (notifyViaSms && orgId && (await maySendTaskSms(supabase, orgId))) {
    sms = await notifyTaskAssigneesViaSms(supabase, {
      orgId,
      taskId: id,
      title: String(updates.title ?? existing.title),
      dueDate: (updates.due_date as string | null | undefined) ?? existing.due_date,
      priority: String(updates.priority ?? existing.priority),
      actorId: user.id,
      memberIds: resolvedMemberIds.length ? resolvedMemberIds : undefined,
    });
  }

  const { data: assignees } = await supabase
    .from("task_assignees")
    .select("task_id, user_id, assignee_name, member_id")
    .eq("task_id", id);

  return NextResponse.json({ ...data, assignees: assignees ?? [], sms });
}

export async function DELETE(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const { error } = await supabase.from("tasks").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

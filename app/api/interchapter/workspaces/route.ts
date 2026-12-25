import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadCan } from "@/lib/api-org-role";
import { interchapterThreadId } from "@/lib/interchapter-thread";
import { logError } from "@/lib/api/errors";

type Client = Awaited<ReturnType<typeof createClient>>;

/** Null when the caller is an officer of one of the two chapters and the proposal was accepted. */
async function requireWorkspaceAccess(supabase: Client, proposalId: string, orgIds: string[]) {
  const { data, error } = await supabase.rpc("can_run_workspace", { p_proposal_id: proposalId, p_org_ids: orgIds });
  if (error) return NextResponse.json({ error: "Couldn't check your access. Try again." }, { status: 503 });
  if (data === true) return null;
  return NextResponse.json({ error: "Officers of the two chapters can use this workspace once the proposal is accepted" }, { status: 403 });
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const proposalId = searchParams.get("proposalId");

  if (id) {
    const { data, error } = await supabase.from("interchapter_workspaces").select("*").eq("id", id).single();
    if (error) return NextResponse.json({ error: error.message }, { status: 404 });
    return NextResponse.json({ workspace: data });
  }

  if (proposalId) {
    const { data } = await supabase.from("interchapter_workspaces").select("*").eq("proposal_id", proposalId).maybeSingle();
    return NextResponse.json({ workspace: data });
  }

  return NextResponse.json({ error: "id or proposalId required" }, { status: 400 });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { proposalId, title } = await request.json();
  if (!proposalId) return NextResponse.json({ error: "proposalId required" }, { status: 400 });

  const { data: existing } = await supabase
    .from("interchapter_workspaces")
    .select("id")
    .eq("proposal_id", proposalId)
    .maybeSingle();

  if (existing) return NextResponse.json({ workspace: existing });

  // The two chapters come from the proposal, not from the browser.
  const { data: proposal } = await supabase
    .from("interchapter_proposals").select("proposing_org_id, target_org_id").eq("id", proposalId).maybeSingle();
  if (!proposal) return NextResponse.json({ error: "We couldn't find that proposal." }, { status: 404 });
  const orgIds = [proposal.proposing_org_id, proposal.target_org_id];
  const denied = await requireWorkspaceAccess(supabase, proposalId, orgIds);
  if (denied) return denied;

  const { data, error } = await supabase.from("interchapter_workspaces").insert({
    proposal_id: proposalId,
    org_ids: orgIds,
    title: title ?? "Joint event workspace",
    status: "active",
  }).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ workspace: data });
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { id, chatMessage, task, taskToggle, budgetLine, guest, riskItem, sharedDocument } = await request.json();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const { data: ws } = await supabase.from("interchapter_workspaces").select("*").eq("id", id).single();
  if (!ws) return NextResponse.json({ error: "We couldn't find that." }, { status: 404 });
  const denied = await requireWorkspaceAccess(supabase, ws.proposal_id, ws.org_ids);
  if (denied) return denied;

  const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  const senderName = profile?.full_name ?? "Officer";

  const updates: Record<string, unknown> = {};

  if (chatMessage) {
    const messages = (ws.chat_messages as unknown[]) ?? [];
    const entry = {
      id: crypto.randomUUID(),
      sender: senderName,
      body: chatMessage,
      created_at: new Date().toISOString(),
    };
    updates.chat_messages = [...messages, entry];

    const orgIds = (ws.org_ids as string[]) ?? [];
    if (orgIds.length >= 2) {
      const [orgA, orgB] = orgIds;
      const tid = interchapterThreadId(orgA, orgB);
      const bodyText = `[Workspace: ${ws.title}] ${chatMessage}`;
      // One message, from the sender's chapter to the other: both can read it.
      const from = (await loadCan(supabase, orgA))("manage_interchapter") ? orgA : orgB;
      const { error: messageError } = await supabase.from("messages").insert({
        org_id: from,
        sender_id: user.id,
        sender_name: senderName,
        thread_id: tid,
        body: bodyText,
        recipient_org_id: from === orgA ? orgB : orgA,
        audience: "interchapter",
      });
      if (messageError) logError("workspaces: chat not copied to messages", messageError);
    }
  }
  if (task) {
    const tasks = (ws.shared_tasks as unknown[]) ?? [];
    updates.shared_tasks = [...tasks, { id: crypto.randomUUID(), ...task, done: false }];
  }
  if (taskToggle?.id !== undefined) {
    const tasks = ((ws.shared_tasks as Array<{ id: string; done?: boolean }>) ?? []).map((t) =>
      t.id === taskToggle.id ? { ...t, done: Boolean(taskToggle.done) } : t,
    );
    updates.shared_tasks = tasks;
  }
  if (budgetLine) {
    const budget = (ws.shared_budget as { line_items?: unknown[] }) ?? {};
    updates.shared_budget = {
      ...budget,
      line_items: [...(budget.line_items ?? []), budgetLine],
    };
  }
  if (guest) {
    const guests = (ws.guest_list as unknown[]) ?? [];
    updates.guest_list = [...guests, guest];
  }
  if (riskItem) {
    updates.risk_checklist = { ...(ws.risk_checklist as object ?? {}), ...riskItem };
  }
  if (sharedDocument) {
    const docs = (ws.shared_documents as unknown[]) ?? [];
    updates.shared_documents = [
      ...docs,
      {
        id: crypto.randomUUID(),
        title: String(sharedDocument.title ?? "Document"),
        url: String(sharedDocument.url ?? ""),
        uploaded_by: senderName,
        created_at: new Date().toISOString(),
      },
    ];
  }

  const { data, error } = await supabase.from("interchapter_workspaces").update(updates).eq("id", id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ workspace: data });
}

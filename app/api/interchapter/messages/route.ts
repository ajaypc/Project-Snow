import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/api-org-role";
import { interchapterThreadId } from "@/lib/interchapter-thread";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const orgId = searchParams.get("org_id");
  const partnerOrgId = searchParams.get("partner_org_id");
  if (!orgId || !partnerOrgId) {
    return NextResponse.json({ error: "org_id and partner_org_id required" }, { status: 400 });
  }

  const tid = interchapterThreadId(orgId, partnerOrgId);

  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("thread_id", tid)
    .order("created_at", { ascending: true })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { orgId, partnerOrgId, body } = await request.json();
  if (!orgId || !partnerOrgId || !body?.trim()) {
    return NextResponse.json({ error: "orgId, partnerOrgId, and body required" }, { status: 400 });
  }

  const denied = await requirePermission(supabase, orgId, "manage_interchapter", "Officers write to other chapters.");
  if (denied) return denied;

  const { data: allowed, error: checkError } = await supabase.rpc("can_message_chapter", {
    p_org_id: orgId,
    p_other_org_id: partnerOrgId,
  });
  if (checkError) return NextResponse.json({ error: "Couldn't check your access. Try again." }, { status: 503 });
  if (allowed !== true) {
    return NextResponse.json({ error: "Send this chapter an event proposal first, then you can message them" }, { status: 403 });
  }

  // The database puts the sender's own name on it.

  const tid = interchapterThreadId(orgId, partnerOrgId);

  const { data, error } = await supabase
    .from("messages")
    .insert({
      org_id: orgId,
      sender_id: user.id,
      sender_name: "Officer",
      thread_id: tid,
      body: body.trim(),
      recipient_org_id: partnerOrgId,
      audience: "interchapter",
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(data, { status: 201 });
}

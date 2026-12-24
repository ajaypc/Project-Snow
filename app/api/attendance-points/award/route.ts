import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/api-org-role";
import { awardCheckInPoints } from "@/lib/attendance-points";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { orgId, memberId, eventId, eventType } = await request.json();
  if (!orgId || !memberId || !eventId || !eventType) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  const denied = await requirePermission(supabase, String(orgId), "manage_events");
  if (denied) return denied;

  const result = await awardCheckInPoints({
    supabase,
    orgId,
    memberId,
    eventId,
    eventType,
    createdBy: user.id,
  });

  return NextResponse.json(result);
}

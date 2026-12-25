import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, userRoute, uuid } from "@/lib/api/org-route";
import { notify } from "@/lib/notifications";

/**
 * A member appeals a standards decision about them. They can't read or change
 * the case itself: file_standards_appeal (migration 224) checks that it is
 * theirs, decided, and not appealed yet. It also checks their membership, so
 * this route does not: a suspended member may appeal (migration 225). Their decisions are read with
 * my_standards_decisions.
 */
export const POST = userRoute(
  { body: z.object({ orgId: uuid, caseId: uuid, reason: z.string().trim().min(1, "Say why you are appealing.").max(4000) }) },
  async ({ supabase, user, body }) => {
    const { orgId } = body;
    const { data: filed, error } = await supabase.rpc("file_standards_appeal", {
      p_org_id: orgId,
      p_case_id: body.caseId,
      p_reason: body.reason,
    });
    if (error) throw error;
    if (filed !== true) return jsonError("This decision can't be appealed. It may be closed, or already appealed.", 409);

    // No name or case details: the title can show on a lock screen.
    await notify({
      orgId,
      to: { permission: "manage_standards" },
      excludeUserIds: [user.id],
      type: "standards_appeal",
      title: "New standards appeal",
      body: "A member appealed a decision. Read it under Appeals in Standards.",
      link: "/standards",
    });
    return NextResponse.json({ ok: true }, { status: 201 });
  },
);

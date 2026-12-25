import { z } from "zod";
import { openFile } from "@/lib/api/open-file";
import { jsonError, orgRoute, uuid } from "@/lib/api/org-route";
import { createPrivateFileLink } from "@/lib/supabase/private-files";

/** Opens a file attached to a task, for anyone who can see the task. */
export const GET = orgRoute(
  {
    query: z.object({ task_id: uuid, file: z.string().min(1).max(2000) }),
    resolveOrgId: async ({ supabase, query }) =>
      (await supabase.from("tasks").select("org_id").eq("id", query.task_id).maybeSingle()).data?.org_id,
  },
  async ({ supabase, orgId, query }) => {
    const { data: task, error } = await supabase
      .from("tasks").select("attachment_urls").eq("id", query.task_id).eq("org_id", orgId).maybeSingle();
    if (error) throw error;
    const attached = (task?.attachment_urls ?? []) as string[];
    if (!attached.includes(query.file)) return jsonError("We couldn't find that file.", 404);
    return openFile(await createPrivateFileLink(supabase, { bucket: "documents", stored: query.file, owner: { orgId }, canView: true }));
  },
);

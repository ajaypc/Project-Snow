import { z } from "zod";
import { openFile } from "@/lib/api/open-file";
import { jsonError, orgRoute, uuid } from "@/lib/api/org-route";
import { createPrivateFileLink } from "@/lib/supabase/private-files";

/** Opens a file from the social library, for anyone who can see the library. */
export const GET = orgRoute(
  {
    params: z.object({ id: uuid }),
    resolveOrgId: async ({ supabase, params }) =>
      (await supabase.from("social_assets").select("org_id").eq("id", params.id).maybeSingle()).data?.org_id,
  },
  async ({ supabase, orgId, params }) => {
    const { data: asset, error } = await supabase
      .from("social_assets").select("file_url").eq("id", params.id).eq("org_id", orgId).maybeSingle();
    if (error) throw error;
    if (!asset) return jsonError("We couldn't find that file.", 404);
    return openFile(await createPrivateFileLink(supabase, { bucket: "documents", stored: asset.file_url, owner: { orgId }, canView: true }));
  },
);

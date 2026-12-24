import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";
import { requirePermission, loadCan } from "@/lib/api-org-role";
import { openFile } from "@/lib/api/open-file";
import { jsonError, orgRoute, uuid } from "@/lib/api/org-route";
import { canViewDocument } from "@/lib/document-access";
import { createPrivateFileLink } from "@/lib/supabase/private-files";
import { logError } from "@/lib/api/errors";

/** Opens an earlier version of a document, for anyone who may open the document. */
export const GET = orgRoute(
  {
    params: z.object({ id: uuid }),
    query: z.object({ version_id: uuid }),
    resolveOrgId: async ({ supabase, params }) =>
      (await supabase.from("documents").select("org_id").eq("id", params.id).maybeSingle()).data?.org_id,
  },
  async ({ supabase, orgId, role, params, query }) => {
    const [doc, version] = await Promise.all([
      supabase.from("documents").select("is_private").eq("id", params.id).eq("org_id", orgId).maybeSingle(),
      supabase.from("document_versions").select("storage_path").eq("id", query.version_id).eq("document_id", params.id).maybeSingle(),
    ]);
    if (doc.error ?? version.error) throw doc.error ?? version.error;
    if (!doc.data || !version.data) return jsonError("We couldn't find that version.", 404);
    return openFile(await createPrivateFileLink(supabase, {
      bucket: "documents", stored: version.data.storage_path, owner: { orgId },
      canView: canViewDocument(await loadCan(supabase, orgId), role, Boolean(doc.data.is_private)),
    }));
  },
);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { id: documentId } = await params;
  const { orgId, storagePath, fileSizeBytes, mimeType } = await request.json();
  if (!orgId || !storagePath) {
    return NextResponse.json({ error: "orgId and storagePath required" }, { status: 400 });
  }

  const denied = await requirePermission(supabase, orgId, "manage_documents");
  if (denied) return denied;

  const { data: doc, error: docErr } = await supabase
    .from("documents")
    .select("*")
    .eq("id", documentId)
    .eq("org_id", orgId)
    .maybeSingle();

  if (docErr || !doc) {
    return NextResponse.json({ error: "We couldn't find that document." }, { status: 404 });
  }

  const currentVersion = Number((doc as { version?: number }).version ?? 1);
  const nextVersion = currentVersion + 1;

  const { error: historyError } = await supabase.from("document_versions").insert({
    document_id: documentId,
    version: currentVersion,
    storage_path: doc.storage_path,
    url: doc.url ?? `storage:${doc.storage_path}`,
    uploaded_by: user.id,
  });
  // Without this row the file being replaced could never be found again.
  if (historyError) {
    logError("documents: version history not saved", historyError);
    return NextResponse.json({ error: "Couldn't keep the earlier version, so nothing was changed. Try again." }, { status: 500 });
  }

  const { data: updated, error: updateError } = await supabase
    .from("documents")
    .update({
      storage_path: storagePath,
      url: `storage:${storagePath}`,
      version: nextVersion,
      file_size_bytes: fileSizeBytes ?? null,
      mime_type: mimeType ?? null,
      uploaded_by: user.id,
    })
    .eq("id", documentId)
    .eq("org_id", orgId)
    .select()
    .single();

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  await supabase.from("audit_logs").insert({
    org_id: orgId,
    actor_id: user.id,
    action: "document_version_uploaded",
    resource_type: "documents",
    resource_id: documentId,
    metadata: { version: nextVersion },
  });

  return NextResponse.json(updated);
}

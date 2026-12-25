/** Files in private storage open through a route that checks access, and only paths are saved. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb, fakeClient, type FakeDb } from "./02-fake-db";

let db: FakeDb;
const sign = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    ...fakeClient(db, "user"),
    storage: { from: (bucket: string) => ({
      createSignedUrl: async (path: string) => { sign(bucket, path); return { data: { signedUrl: `https://files.test/${bucket}/${path}` }, error: null }; },
      upload: async (path: string) => ({ data: { path }, error: null }),
      getPublicUrl: () => { throw new Error("private files have no public link"); },
    }) },
  }),
}));

import { GET as openVersion, POST as addVersion } from "@/app/api/documents/[id]/version/route";
import { GET as openReceipt } from "@/app/api/reimbursements/signed-url/route";
import { GET as openSocial } from "@/app/api/social-assets/[id]/file/route";
import { POST as uploadSocial } from "@/app/api/social-assets/upload/route";
import { GET as openAttachment } from "@/app/api/tasks/attachments/route";

const ORG = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222", ID = "33333333-3333-4333-8333-333333333333";
const old = (bucket: string, path: string) => `https://x.supabase.co/storage/v1/object/public/${bucket}/${path}`;
const get = (query: Record<string, string> = {}) => new Request(`https://t.test/api?${new URLSearchParams(query)}`);
const at = { params: Promise.resolve({ id: ID }) };
const signInAs = (role: string, org = ORG) => { db.tables.org_members = [{ org_id: org, user_id: "u1", role, status: "active", organizations: { settings: {} } }]; };
const attachment = (file: string) => openAttachment(get({ task_id: ID, file }));
const receipt = () => openReceipt(get({ org_id: ORG, reimbursement_id: ID }));

beforeEach(() => {
  sign.mockReset();
  db = createFakeDb();
  db.tables = {
    tasks: [{ id: ID, org_id: ORG, attachment_urls: [`${ORG}/tasks/a.pdf`, old("documents", `${ORG}/tasks/b%20c.pdf`), `${OTHER}/secret.pdf`] }],
    social_assets: [{ id: ID, org_id: ORG, file_url: `${ORG}/u1/logo.png` }],
    documents: [{ id: ID, org_id: ORG, is_private: false, storage_path: `${ORG}/v2.pdf`, url: null, version: 2 }],
    document_versions: [{ id: ID, document_id: ID, storage_path: `${ORG}/v1.pdf` }],
    reimbursements: [{ id: ID, org_id: ORG, submitted_by: "u1", receipt_url: `${ORG}/receipts/r.pdf` }],
  };
  signInAs("general_member");
});

describe("opening private files", () => {
  it("task attachment: opens a saved path, and a public link saved before this fix", async () => {
    const res = await attachment(`${ORG}/tasks/a.pdf`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`https://files.test/documents/${ORG}/tasks/a.pdf`);
    expect((await attachment(old("documents", `${ORG}/tasks/b%20c.pdf`))).status).toBe(302);
    expect(sign).toHaveBeenLastCalledWith("documents", `${ORG}/tasks/b c.pdf`);
  });

  it("task attachment: refuses a file that isn't on the task, another chapter's file, and people outside the chapter", async () => {
    expect((await attachment(`${ORG}/bylaws.pdf`)).status).toBe(404);
    expect((await attachment(`${OTHER}/secret.pdf`)).status).toBe(404);
    signInAs("president", OTHER);
    expect((await attachment(`${ORG}/tasks/a.pdf`)).status).toBe(403);
    expect(sign).not.toHaveBeenCalled();
  });

  it("social file: opens, and only for the chapter", async () => {
    expect((await openSocial(get(), at)).status).toBe(302);
    signInAs("president", OTHER);
    expect((await openSocial(get(), at)).status).toBe(403);
  });

  it("earlier document version: a private document's versions need the same access as the document", async () => {
    const open = () => openVersion(get({ version_id: ID }), at);
    expect((await open()).headers.get("location")).toBe(`https://files.test/documents/${ORG}/v1.pdf`);
    db.tables.documents[0].is_private = true;
    expect((await open()).status).toBe(403);
    signInAs("secretary");
    expect((await open()).status).toBe(302);
  });

  it.each([`${ORG}/receipts/r.pdf`, old("receipts", `${ORG}/receipts/r.pdf`)])("receipt: %s opens for the person who asked", async (stored) => {
    db.tables.reimbursements[0].receipt_url = stored;
    const res = await receipt();
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe(`https://files.test/receipts/${ORG}/receipts/r.pdf`);
  });

  it("receipt: someone else's opens for the treasurer, not for a member", async () => {
    db.tables.reimbursements[0].submitted_by = "u2";
    expect((await receipt()).status).toBe(403);
    signInAs("treasurer");
    expect((await receipt()).status).toBe(200);
  });
});

describe("saving private files", () => {
  it("social upload answers with a path", async () => {
    const form = new FormData();
    form.append("org_id", ORG);
    form.append("file", new File(["x"], "logo é.png", { type: "image/png" }));
    const res = await uploadSocial(new Request("https://t.test/api", { method: "POST", body: form }));
    expect(res.status).toBe(201);
    expect((await res.json()).fileUrl).toMatch(new RegExp(`^${ORG}/u1/\\d+-logo__?\\.png$`));
  });

  it("a new document version saves no public link", async () => {
    signInAs("secretary");
    const res = await addVersion(new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ orgId: ORG, storagePath: `${ORG}/v3.pdf` }) }), at);
    expect(res.status).toBe(200);
    expect(db.tables.documents[0]).toMatchObject({ storage_path: `${ORG}/v3.pdf`, url: `storage:${ORG}/v3.pdf`, version: 3 });
    expect(db.tables.document_versions[1]).toMatchObject({ storage_path: `${ORG}/v2.pdf`, url: `storage:${ORG}/v2.pdf`, version: 2 });
  });

  it("a new document version changes nothing when the earlier one can't be kept", async () => {
    signInAs("secretary");
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.failOn.add("document_versions.insert");
    const res = await addVersion(new Request("https://t.test/api", { method: "POST", body: JSON.stringify({ orgId: ORG, storagePath: `${ORG}/v3.pdf` }) }), at);
    expect(res.status).toBe(500);
    expect(db.tables.documents[0]).toMatchObject({ storage_path: `${ORG}/v2.pdf`, version: 2 });
  });
});

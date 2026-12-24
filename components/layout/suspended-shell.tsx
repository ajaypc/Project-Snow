"use client";

import { usePathname, useRouter } from "next/navigation";
import { ActiveOrgProvider } from "@/components/providers/active-org-provider";
import { SuspendedChapters } from "@/components/standards/suspended-chapters";
import { Button, PageHeader } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import type { SuspendedChapter } from "@/lib/suspended-memberships";

/** The whole app for someone whose only chapters have suspended them: this notice, and their own account. */
export function SuspendedShell({ chapters, children }: { chapters: SuspendedChapter[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const onAccount = pathname === "/profile" || pathname === "/account";

  async function signOut() {
    await createClient().auth.signOut();
    router.push("/login");
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 ds-page-stack">
      {onAccount ? (
        <>
          <div><Button size="sm" variant="secondary" onClick={() => router.push("/suspended")}>Back</Button></div>
          <ActiveOrgProvider initial={null}>{children}</ActiveOrgProvider>
        </>
      ) : (
        <>
          <PageHeader
            title="Membership suspended"
            action={
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => router.push("/profile")}>Your account</Button>
                <Button size="sm" variant="secondary" onClick={signOut}>Sign out</Button>
              </div>
            }
          />
          <SuspendedChapters chapters={chapters} />
        </>
      )}
    </main>
  );
}

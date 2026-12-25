"use client";

import { useEffect, useState } from "react";
import { MyDecisions } from "@/components/standards/my-decisions";
import { MyObligations } from "@/components/standards/my-obligations";
import { createClient } from "@/lib/supabase/client";
import type { SuspendedChapter } from "@/lib/suspended-memberships";

/** Each chapter the member is suspended from, with the decisions about them and a way to appeal. */
export function SuspendedChapters({ chapters }: { chapters: SuspendedChapter[] }) {
  return (
    <>
      {chapters.map((c) => (
        <section key={c.org_id} className="space-y-3" aria-label={c.org_name}>
          <div>
            <h2 className="text-base font-semibold text-foreground">Your membership in {c.org_name} is suspended</h2>
            <p className="text-sm text-muted-foreground">
              You can&apos;t open the chapter until an officer lifts the suspension. Decisions about you are below, and you can appeal them here.
              To pay a fine or ask a question, contact a chapter officer.
            </p>
          </div>
          <MyDecisions orgId={c.org_id} />
          <MyObligations orgId={c.org_id} quiet />
        </section>
      ))}
    </>
  );
}

/** For someone active in one chapter and suspended from another. Shows nothing for everyone else. */
export function MySuspendedChapters() {
  const [chapters, setChapters] = useState<SuspendedChapter[]>([]);
  useEffect(() => {
    let current = true;
    void createClient().rpc("my_suspended_memberships").then(({ data }) => { if (current) setChapters((data ?? []) as SuspendedChapter[]); });
    return () => { current = false; };
  }, []);
  return chapters.length > 0 ? <SuspendedChapters chapters={chapters} /> : null;
}

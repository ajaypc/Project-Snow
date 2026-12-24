"use client";

import { PageHeader } from "@/components/ui";
import { MyDecisions } from "@/components/standards/my-decisions";
import { MyObligations } from "@/components/standards/my-obligations";
import { MySuspendedChapters } from "@/components/standards/suspended-chapters";
import { useOrg } from "@/hooks/use-org";

/** Decisions about the member, and what they were asked to do. Only ever their own. */
export default function MyStandardsPage() {
  const { orgId } = useOrg();
  return (
    <div className="ds-page-stack max-w-2xl mx-auto">
      <PageHeader title="My standards" description="Decisions about you, and what you need to complete. Fines are in your dues under Payments." />
      {orgId && <MyDecisions orgId={orgId} />}
      {orgId && <MyObligations orgId={orgId} />}
      <MySuspendedChapters />
    </div>
  );
}

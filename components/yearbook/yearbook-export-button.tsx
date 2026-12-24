"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui";

export function YearbookExportButton({ orgId, disabled }: { orgId: string; disabled?: boolean }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<Download size={14} />}
      onClick={() => window.open(`/api/yearbook/export/pdf?org_id=${encodeURIComponent(orgId)}`, "_blank")}
      disabled={disabled}
      className="officer-touch"
    >
      Download PDF
    </Button>
  );
}

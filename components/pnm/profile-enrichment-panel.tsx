"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, Sparkles } from "lucide-react";
import toast from "react-hot-toast";
import { Alert, Button, Card, CardHeader, Input, Textarea } from "@/components/ui";
import type { PnmLead } from "@/types";

interface ProfileEnrichmentPanelProps {
  orgId: string | null;
  pnm: PnmLead | null;
  onEnriched?: () => void;
}

export function ProfileEnrichmentPanel({ orgId, pnm, onEnriched }: ProfileEnrichmentPanelProps) {
  const [bioText, setBioText] = useState(pnm?.instagram_bio_text ?? "");
  const [handle, setHandle] = useState(pnm?.instagram_handle ?? "");
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);

  if (!pnm) {
    return (
      <Card>
        <p className="text-sm text-muted-foreground">Choose a recruit from the list to add their interests.</p>
      </Card>
    );
  }

  const instagramUrl = handle
    ? `https://instagram.com/${handle.replace(/^@/, "")}`
    : null;

  async function enrich() {
    if (!pnm || !orgId || !bioText.trim()) {
      toast.error("Paste their bio first");
      return;
    }
    if (!consent) {
      toast.error("Tick the box to confirm they agreed");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/pnm/enrich-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pnmId: pnm.id,
          orgId,
          bioText,
          instagramHandle: handle,
          consentConfirmed: true,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Found ${data.extracted?.interests?.length ?? 0} interests`);
        onEnriched?.();
      } else {
        toast.error(data.error ?? "Couldn't read that bio. Try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="space-y-4">
      <CardHeader
        title="Interests from their bio"
        description="Only with their permission"
        icon={<Sparkles size={16} />}
      />

      <Alert
        type="info"
        title="How this works"
        description="Open their public Instagram, copy the bio and paste it below. We pick out their interests to find members they'd get on with. TouseOS never opens Instagram for you."
      />

      <div className="flex flex-wrap gap-2 items-end">
        <Input
          label="Instagram handle"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder="@username"
          className="flex-1 min-w-[140px]"
        />
        {instagramUrl && (
          <a
            href={instagramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm text-greek-600 hover:underline pb-1"
          >
            Open profile <ExternalLink size={14} />
          </a>
        )}
      </div>

      <Textarea
        label="Paste public bio"
        value={bioText}
        onChange={(e) => setBioText(e.target.value)}
        placeholder="Paste the text here"
        rows={6}
      />

      <label className="flex items-start gap-3 cursor-pointer border border-border rounded-lg p-3">
        <input
          type="checkbox"
          className="mt-1 rounded"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        <span className="text-sm text-muted-foreground">
          They know that their <strong>public</strong> profile is used only to match them with members, and they agreed to it.
        </span>
      </label>

      {pnm.profile_enriched_at && (
        <p className="text-xs text-muted-foreground">
          Last updated {new Date(pnm.profile_enriched_at).toLocaleString()}
          {pnm.ai_interest_summary && ` — ${pnm.ai_interest_summary}`}
        </p>
      )}

      {pnm.interests?.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {pnm.interests.map((i) => (
            <span key={i} className="text-xs bg-surface-2 rounded-full px-2 py-0.5 text-muted-foreground">
              {i}
            </span>
          ))}
        </div>
      )}

      <Button onClick={enrich} loading={loading} icon={<Sparkles size={14} />} disabled={!consent || !bioText.trim()}>
        Find interests
      </Button>

      <p className="text-xs text-muted-foreground">
        Need official API integration later? Use Meta&apos;s Instagram Graph API with org approval — see{" "}
        <Link href="https://developers.facebook.com/docs/instagram-api" className="text-greek-600 hover:underline" target="_blank" rel="noopener noreferrer">
          Meta developer docs
        </Link>.
      </p>
    </Card>
  );
}

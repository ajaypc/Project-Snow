"use client";

import { useState } from "react";
import { Copy, Link2, QrCode } from "lucide-react";
import toast from "react-hot-toast";
import { Button, Card, CardHeader, Input } from "@/components/ui";
import { QRCodeSVG } from "qrcode.react";

interface RecruitmentLinksPanelProps {
  orgName: string;
  joinSlug: string | null;
}

/** "spring-rush-2027": the recruitment coming up next. */
function currentCampaign(): string {
  const now = new Date();
  const month = now.getMonth();
  // Fall recruitment ends by October; after that people plan the spring one.
  if (month >= 9) return `spring-rush-${now.getFullYear() + 1}`;
  return `${month >= 4 ? "fall" : "spring"}-rush-${now.getFullYear()}`;
}

export function RecruitmentLinksPanel({ orgName, joinSlug }: RecruitmentLinksPanelProps) {
  const [campaign, setCampaign] = useState(currentCampaign);
  const [refMember, setRefMember] = useState("");

  if (!joinSlug) {
    return (
      <Card>
        <p className="text-sm text-muted-foreground">Your links aren&apos;t ready yet. Reload the page to try again.</p>
      </Card>
    );
  }

  const base = typeof window !== "undefined"
    ? `${window.location.origin}/join/${joinSlug}`
    : `/join/${joinSlug}`;

  function buildUrl(extra: Record<string, string>) {
    const params = new URLSearchParams(extra);
    const q = params.toString();
    return q ? `${base}?${q}` : base;
  }

  const links = [
    {
      label: "General interest form",
      url: buildUrl({}),
      description: "Your main form",
    },
    {
      label: "Campaign tracking",
      url: buildUrl({ campaign }),
      description: `Tags leads with campaign: ${campaign || "—"}`,
    },
    {
      label: "Member referral link",
      url: buildUrl({ campaign, ref: refMember || "member" }),
      description: "Shows which member shared it",
    },
    {
      label: "Instagram bio link",
      url: buildUrl({ campaign: "instagram-bio", utm_source: "instagram" }),
      description: "For your Instagram bio",
    },
  ];

  function copy(url: string) {
    navigator.clipboard.writeText(url);
    toast.success("Link copied");
  }

  const qrUrl = links[1]?.url ?? base;

  return (
    <Card className="space-y-4">
      <CardHeader
        title="Recruitment links"
        description="Share these so people can sign up"
        icon={<Link2 size={16} />}
      />

      <div className="grid sm:grid-cols-2 gap-3">
        <Input
          label="Campaign name"
          value={campaign}
          onChange={(e) => setCampaign(e.target.value)}
          placeholder={currentCampaign()}
        />
        <Input
          label="Member sharing it"
          value={refMember}
          onChange={(e) => setRefMember(e.target.value)}
          placeholder="Alex Johnson"
        />
      </div>

      <div className="space-y-3">
        {links.map((link) => (
          <div key={link.label} className="p-3 rounded-lg border border-border">
            <p className="text-sm font-medium">{link.label}</p>
            <p className="text-xs text-muted-foreground mb-2">{link.description}</p>
            <p className="text-xs font-mono break-all text-greek-600 mb-2">{link.url}</p>
            <Button size="sm" variant="secondary" icon={<Copy size={14} />} onClick={() => copy(link.url)}>
              Copy
            </Button>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-lg bg-surface-1">
        <div className="bg-white p-3 rounded-lg">
          <QRCodeSVG value={qrUrl} size={120} />
        </div>
        <div>
          <p className="text-sm font-medium flex items-center gap-1">
            <QrCode size={16} /> QR code for a table
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Print for {orgName} events. Leads flow into PNM CRM with campaign tracking.
          </p>
        </div>
      </div>
    </Card>
  );
}

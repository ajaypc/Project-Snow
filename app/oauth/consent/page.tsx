import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { ConsentForm } from "@/components/auth/consent-form";
import { Alert } from "@/components/ui";
import { isMcpEnabled } from "@/lib/mcp/access";
import { isSafeReturn, returnPlace } from "@/lib/mcp/app-pass";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Connect an app" };
export const dynamic = "force-dynamic";

/**
 * Where Supabase sends someone who is connecting an AI app. The middleware has
 * already sent signed-out people to the login page and back here.
 */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string | string[] }> }) {
  if (!isMcpEnabled()) notFound();
  const { authorization_id: id } = await searchParams;
  const supabase = await createClient();
  const { data, error } = typeof id === "string" && id ? await supabase.auth.oauth.getAuthorizationDetails(id) : { data: null, error: true };

  if (error || !data) {
    return (
      <AuthShell title="This request has expired" subtitle="Nothing was connected.">
        <Alert type="warning" title="Go back to the app you came from and connect again." />
      </AuthShell>
    );
  }
  // They said yes to this app before.
  if ("redirect_url" in data) {
    if (!isSafeReturn(data.redirect_url)) notFound();
    redirect(data.redirect_url);
  }

  return (
    <AuthShell title={`Connect ${data.client.name || "this app"}?`} subtitle={`You are signed in as ${data.user.email}.`}>
      <ConsentForm authorizationId={data.authorization_id} appName={data.client.name || "This app"} place={returnPlace(data.redirect_uri)} />
    </AuthShell>
  );
}

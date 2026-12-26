"use client";

import { useCallback, useEffect, useState } from "react";
import { Plug } from "lucide-react";
import toast from "react-hot-toast";
import { Alert, Button, Card, CardHeader, LocalTime, useConfirm } from "@/components/ui";
import { toastResponseError } from "@/lib/client/mutate";

interface ConnectedApp { id: string; name: string; since: string }

/** AI apps that may read this person's TouseOS data, each with a way to stop it. Hidden where connecting is switched off. */
export function ConnectedAppsCard() {
  const confirm = useConfirm();
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/oauth/apps").catch(() => null);
    setFailed(!res?.ok);
    if (!res?.ok) return;
    const data = (await res.json()) as { enabled: boolean; apps: ConnectedApp[] };
    setApps(data.enabled ? data.apps : null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function disconnect(app: ConnectedApp) {
    const ok = await confirm({ title: `Disconnect ${app.name}?`, description: "It stops being able to read your TouseOS data right away. You can connect it again later.", confirmLabel: "Disconnect" });
    if (!ok) return;
    const res = await fetch("/api/oauth/apps", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: app.id }) }).catch(() => null);
    if (!res?.ok) {
      if (res) void toastResponseError(res, "Couldn't disconnect the app. Try again.");
      else toast.error("Could not reach the server. Try again.");
      return;
    }
    toast.success(`${app.name} is disconnected`);
    void load();
  }

  if (!apps && !failed) return null;
  return (
    <Card>
      <CardHeader title="Connected AI apps" icon={<Plug size={16} />} />
      {failed ? <Alert type="error" title="Couldn't load your connected apps. Reload the page to try again." /> : null}
      {apps?.length === 0 ? <p className="m-0 text-sm text-muted-foreground">No AI app can read your TouseOS data.</p> : null}
      <ul className="m-0 list-none space-y-3 p-0">
        {apps?.map((app) => (
          <li key={app.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="m-0 truncate text-sm font-medium">{app.name}</p>
              <p className="m-0 text-xs text-muted-foreground">Can read what you can see, since <LocalTime iso={app.since} style="day" /></p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void disconnect(app)}>Disconnect</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

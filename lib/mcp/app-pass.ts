/**
 * `client_id` of a pass given to a connected AI app. Null for an ordinary
 * sign-in. Reads the pass only; it does not check that the pass is real.
 */
export function connectedAppId(accessToken: string | null | undefined): string | null {
  try {
    const body = String(accessToken).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(body)) as { client_id?: unknown };
    return typeof claims.client_id === "string" && claims.client_id ? claims.client_id : null;
  } catch {
    return null;
  }
}

/** Where a connected app may send someone back to. Never a link that would run script on our page. */
export function isSafeReturn(url: string): boolean {
  try {
    return !/^(javascript|data|vbscript|blob|file|about):$/i.test(new URL(url).protocol);
  } catch {
    return false;
  }
}

/** How the consent page names the place the pass goes: a site, or an app on this computer. */
export function returnPlace(url: string): string {
  try {
    const { protocol, hostname, host } = new URL(url);
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") return "an app on this computer";
    return protocol === "https:" || protocol === "http:" ? host : `an app on this device (${protocol.slice(0, -1)})`;
  } catch {
    return "an unknown place";
  }
}

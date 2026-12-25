import type { Page } from "@playwright/test";
import type { Permission } from "@/lib/permissions";
import type { Group } from "./people";

/** The main button on a page, and the permissions its API route asks for (any one of them). */
interface MainButton { path: string; name: string; needs: Permission[]; only?: Group[]; role?: "button" | "link" }

/**
 * `needs` is copied from the route, not from the page, so a page that shows a
 * button the server would refuse fails here. The routes' own list is CASES in
 * tests/unit/route-permissions.test.ts.
 */
export const BUTTONS: MainButton[] = [
  { path: "/alumni", name: "Add alumni", needs: ["manage_alumni", "edit_roster"] },
  { path: "/attendance-points", name: "Award", needs: ["manage_events", "edit_roster"] },
  { path: "/big-little", name: "Create match", needs: ["edit_roster", "manage_recruitment"] },
  { path: "/club/elections", name: "New election", needs: ["manage_org_settings"] },
  { path: "/club/membership", name: "Add applicant", needs: ["edit_roster"] },
  { path: "/comms", name: "Announcement", needs: ["send_announcements"] },
  { path: "/comms", name: "Email members", needs: ["send_mass_texts"] },
  { path: "/documents", name: "Upload", needs: ["manage_documents"] },
  // The home pages link to the event form, so these are links.
  { path: "/dashboard", name: "New event", role: "link", needs: ["manage_events"] },
  { path: "/sports", name: "New event", role: "link", needs: ["manage_events"] },
  { path: "/club", name: "New event", role: "link", needs: ["manage_events"] },
  { path: "/events", name: "New event", role: "link", needs: ["manage_events"] },
  { path: "/engagement", name: "New brotherhood event", needs: ["manage_events"] },
  { path: "/equipment", name: "Add item", needs: ["manage_equipment", "admin"] },
  { path: "/forms", name: "New form", needs: ["manage_forms"] },
  { path: "/governance", name: "New vote", needs: ["manage_org_settings"] },
  { path: "/governance", name: "Schedule meeting", needs: ["manage_governance", "manage_org_settings"] },
  { path: "/housing", name: "Add room", needs: ["manage_housing"] },
  { path: "/injuries", name: "File report", needs: ["view_injuries", "manage_injuries"] },
  { path: "/nme", name: "Add lesson", needs: ["manage_nme", "edit_roster"] },
  { path: "/payments", name: "New charge", needs: ["manage_payments"] },
  { path: "/philanthropy", name: "New campaign", needs: ["manage_events", "manage_payments"] },
  { path: "/pnm", name: "Add recruit", needs: ["manage_recruitment"] },
  { path: "/risk", name: "Event checklist", needs: ["manage_incidents"] },
  { path: "/roster", name: "Invite members", needs: ["edit_roster"] },
  { path: "/social-calendar", name: "Schedule post", needs: ["manage_events", "edit_roster"] },
  { path: "/social-collab", name: "New collab", needs: ["manage_social"] },
  { path: "/social-assets", name: "Add to library", needs: ["manage_social"] },
  { path: "/standards", name: "New case", needs: ["manage_standards"] },
  { path: "/standings", name: "Log game", needs: ["manage_events"] },
  { path: "/tournaments", name: "Add a game", needs: ["manage_events"] },
  { path: "/travel", name: "New trip", needs: ["manage_travel", "edit_roster"], only: ["chapter"] },
  { path: "/travel", name: "New trip", needs: ["manage_travel"], only: ["team"] },
  { path: "/tryouts", name: "Add candidate", needs: ["manage_tryouts"] },
];

/** Buttons on the open page that are there for someone who can't use them, or missing for someone who can. */
export async function buttonProblems(page: Page, path: string, group: Group, held: Set<Permission>): Promise<string[]> {
  const problems: string[] = [];
  for (const button of BUTTONS.filter((b) => b.path === path && (b.only?.includes(group) ?? true))) {
    const found = page.getByRole(button.role ?? "button", { name: button.name, exact: true }).filter({ visible: true }).first();
    const works = (await found.count()) > 0 && (await found.isEnabled());
    const allowed = button.needs.some((permission) => held.has(permission));
    if (works && !allowed) problems.push(`shows "${button.name}", which the server refuses`);
    if (!works && allowed) problems.push(`has no working "${button.name}" button`);
  }
  return problems;
}

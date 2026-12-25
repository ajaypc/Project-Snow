import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadActiveMembershipServer } from "@/lib/active-org-membership-server";
import { homePathForOrgType } from "@/lib/resolve-home";

/** Sends the person to the home page of the group every other page will use. */
export default async function HomeRedirectPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/onboarding");

  const membership = await loadActiveMembershipServer(user.id);
  if (!membership) redirect("/onboarding");

  redirect(homePathForOrgType(membership.orgType));
}

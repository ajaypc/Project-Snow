import { expect, test } from "@playwright/test";
// Makes a throwaway person on the local database only, and removes them after.
import { db, demoEmail, password, removeDemo, signInCookies } from "../../scripts/workflow-gifs/demo-group.mjs";

const NAME = "twogroups";

test.beforeAll(() => removeDemo(NAME));
test.afterAll(() => removeDemo(NAME));

/** Someone in a fraternity and a club once bounced between both home pages forever. */
test("a person in two kinds of group lands on one home page after signing in", async ({ page, context, baseURL }) => {
  const email = demoEmail(NAME, "Sam Two");
  const made = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Sam Two" } });
  const userId = made.data.user!.id;
  const make = async (name: string, type: string) => {
    const { data, error } = await db.from("organizations").insert({ name, type, contact_email: email, settings: { demo_workflow: NAME } }).select("id").single();
    expect(error).toBeNull();
    return data!.id as string;
  };
  // Made in one order and joined in the other, which is what set it off.
  const fraternity = await make("Demo Fraternity", "fraternity");
  const club = await make("Demo Club", "general_org");
  for (const [org_id, joined_at] of [[club, "2026-01-01"], [fraternity, "2026-02-01"]]) {
    const { error } = await db.from("org_members").insert({ org_id, user_id: userId, role: "president", status: "active", joined_at });
    expect(error).toBeNull();
  }

  await context.addCookies(await signInCookies(email, baseURL!));
  await page.goto("/home");
  await expect(page.locator("h1").first()).toHaveText("Club home");

  // The page may settle on its own address once. Going anywhere else is the bug.
  const sentTo: string[] = [];
  page.on("framenavigated", (frame) => {
    const path = new URL(frame.url()).pathname;
    if (frame === page.mainFrame() && path !== "/club") sentTo.push(path);
  });
  await page.waitForTimeout(3000);
  expect(sentTo).toEqual([]);
  await expect(page.getByText("isn't part of your kind of group")).toHaveCount(0);
  await expect(page.getByText("Demo Club").first()).toBeVisible();
});

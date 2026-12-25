import { expect, test } from "@playwright/test";
// Makes a throwaway person on the local database only, and removes them after.
import { db, demoEmail, makeGroup, removeDemo, signInCookies } from "../../scripts/workflow-gifs/demo-group.mjs";

const NAME = "journeytest";
const ME = "Jo Walker";

test.beforeAll(() => removeDemo(NAME));
test.afterAll(() => removeDemo(NAME));

test("a visit is recorded with its pages, a finished job and one left unfinished", async ({ page, context, baseURL }) => {
  const group = await makeGroup(NAME, { name: "Demo Chapter", type: "fraternity" }, [[ME, "owner"]]);
  await context.addCookies(await signInCookies(demoEmail(NAME, ME), baseURL!));

  await page.goto("/tasks");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await page.getByRole("dialog").getByLabel(/^Title/).fill("A private thing to do");
  await page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByText("A private thing to do").first()).toBeVisible();

  await page.goto("/risk");
  await page.getByRole("button", { name: "File report", exact: true }).click();
  await page.getByRole("dialog").getByLabel(/^Description/).fill("Something private");
  await page.getByRole("dialog").getByRole("button", { name: "Submit report", exact: true }).click();
  await expect(page.getByText("Incident report filed")).toBeVisible();

  await page.goto("/payments");
  await page.getByRole("button", { name: /^New charge/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goto("/events");
  await expect(page.locator("h1:visible").first()).toBeVisible();
  await page.goto("/login");

  const userId = group.ids[ME].userId;
  await expect.poll(async () => (await db.from("user_journeys").select("path").eq("user_id", userId)).data?.[0]?.path ?? "", { timeout: 25_000 }).toContain("/events");
  const { data: journeys } = await db.from("user_journeys").select("*").eq("user_id", userId);
  expect(journeys).toHaveLength(1);
  expect(journeys![0]).toMatchObject({ person: ME, role: "owner", group_name: "Demo Chapter" });
  expect(journeys![0].path).toMatch(/\/tasks > .*\[Assign a task\].* > \/payments > .*\/events/);

  const { data: jobs } = await db.from("user_workflows").select("workflow, result").eq("user_id", userId);
  expect(jobs).toContainEqual({ workflow: "Assign a task", result: "done" });
  expect(jobs).toContainEqual({ workflow: "A form on /payments", result: "left" });

  // Nothing typed, and nothing about the incident report.
  const { data: rows } = await db.from("user_journey").select("*").eq("user_id", userId);
  expect(JSON.stringify(rows)).not.toMatch(/private|risk|incident/i);
});

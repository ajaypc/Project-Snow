import { expect, type Page } from "@playwright/test";
import { skipPrefetch, visit } from "./page-problems";
import { person, signIn, test } from "./people";

/**
 * Pictures of the pages people see most. Letters are drawn differently on
 * each kind of computer, so the pictures are from a Mac and only compared on one.
 */
test.skip(process.platform !== "darwin", "The saved pictures are from a Mac.");

/** Photos and the number of new notifications change by themselves. Cover them, keep the layout. */
const changing = (page: Page) => [page.locator("img"), page.locator('nav a[href="/notifications"]')];

test("login", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page).toHaveScreenshot("login.png", { mask: changing(page) });
});

for (const [name, path, role] of [["dues", "/payments", "general_member"], ["dashboard", "/dashboard", "president"]] as const) {
  test(name, async ({ page, baseURL }) => {
    await signIn(page, person("chapter", role), baseURL!);
    await skipPrefetch(page);
    await visit(page, path);
    await expect(page).toHaveScreenshot(`${name}.png`, { mask: changing(page) });
  });
}

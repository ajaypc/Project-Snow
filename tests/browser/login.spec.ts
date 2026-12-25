import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { password, person, test } from "./people";

async function signIn(page: Page) {
  await page.getByLabel("Email").fill(person("chapter", "general_member").email);
  await page.getByLabel("Password", { exact: true }).fill(password());
  await page.getByRole("button", { name: /^(sign|log) in$/i }).click();
}

test("someone signs in with the form and lands on their home page", async ({ page }) => {
  await page.goto("/login");
  await signIn(page);
  await expect(page).not.toHaveURL(/login/);
  await expect(page.locator("h1:visible").first()).toBeVisible();
});

test("a wrong password says so and keeps the email", async ({ page }) => {
  const { email } = person("chapter", "general_member");
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: /^(sign|log) in$/i }).click();
  await expect(page.getByText(/password/i).filter({ hasText: /match|wrong|incorrect|invalid|right/i })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);
});

test("a page that needs signing in sends a stranger to sign in", async ({ page }) => {
  await page.goto("/payments?tab=mine");
  await expect(page).toHaveURL("/login?next=%2Fpayments%3Ftab%3Dmine");
});

test("signing in goes on to the page they asked for, but never to another website", async ({ page }) => {
  for (const [next, lands] of [["/tasks", "/tasks"], ["//example.com/steal", "/dashboard"], ["/\t/example.com", "/dashboard"]]) {
    await page.context().clearCookies();
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await signIn(page);
    await expect(page).toHaveURL(lands);
    // Already signed in: the same address again must not leave the site either.
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await expect(page).toHaveURL(lands);
  }
});

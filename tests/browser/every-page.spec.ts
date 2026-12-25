import { mkdirSync, writeFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { buildSidebarNavigation } from "@/lib/sidebar-navigation";
import { buttonProblems } from "./buttons";
import { skipPrefetch, visit, type Visit } from "./page-problems";
import { PEOPLE, permissionsOf, PRODUCT, signIn, test } from "./people";

/** Set to a folder to save what each page says, for reading the wording. */
const SAVE_TEXT = process.env.SAVE_PAGE_TEXT;

for (const who of PEOPLE) {
  test(`${who.name}: every page in the menu opens cleanly, with only the buttons they can use`, async ({ page, baseURL }) => {
    const held = await permissionsOf(await signIn(page, who, baseURL!));
    await skipPrefetch(page);
    const paths = [...new Set(buildSidebarNavigation(PRODUCT[who.group]).flatMap((s) => s.items.map((i) => i.href)))];
    const visits: Visit[] = [];
    for (const path of paths) visits.push(await visit(page, path, () => buttonProblems(page, path, who.group, held)));

    if (SAVE_TEXT) {
      mkdirSync(SAVE_TEXT, { recursive: true });
      writeFileSync(`${SAVE_TEXT}/${who.group}-${who.role}.json`, JSON.stringify(visits, null, 1));
    }
    expect(visits.filter((v) => v.problems.length).map((v) => `${v.path}: ${v.problems.join("; ")}`)).toEqual([]);
  });
}

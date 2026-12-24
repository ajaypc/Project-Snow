import type { Page, Request, Response } from "@playwright/test";

/** Text no one should ever see. */
const BROKEN = [
  /\bundefined\b/, /\bNaN\b/, /\[object \w+\]/, /Invalid Date/, /\bnull\b/,
  /row-level security/i, /violates \w+/i, /permission denied for/i, /schema cache/i, /PGRST\d+/, /JSON object requested/i,
];
/** A code from the database shown as it is stored: "general_member", "in_progress". */
const RAW_CODE = /(?<![\w@./-])[a-z]+(?:_[a-z]+)+(?![\w@/-]|\.\w)/g;

export function textProblems(text: string): string[] {
  const broken = BROKEN.map((pattern) => text.match(pattern)?.[0]).filter(Boolean).map((found) => `shows "${found}"`);
  const codes = [...new Set(text.match(RAW_CODE) ?? [])].map((code) => `shows the code "${code}"`);
  return [...broken, ...codes];
}

export interface Visit { path: string; heading: string; text: string; problems: string[] }

const LONGEST_WAIT = 20_000;

const isData = (url: string) => /^\/(api|rest|auth)\//.test(new URL(url).pathname);

/** Pages fetched ahead of a click are not needed here, and there are dozens on every screen. */
export async function skipPrefetch(page: Page): Promise<void> {
  await page.route(/[?&]_rsc=/, (route) => (route.request().headers()["next-router-prefetch"] ? route.abort() : route.continue()));
}

/** The server sends the page first and React takes over a moment later. Until then nothing loads and no button is decided. */
const isLive = (page: Page) => page.evaluate(() => {
  const heading = document.querySelector("h1");
  return Boolean(heading && Object.keys(heading).some((key) => key.startsWith("__react")));
}).catch(() => false);

/**
 * Waits until the page is live and has its data: nothing being loaded for half
 * a second and no grey placeholders. Not "networkidle", which chat pages never reach.
 */
async function settled(page: Page, busy: Set<unknown>): Promise<boolean> {
  const end = Date.now() + LONGEST_WAIT;
  let quietSince = Date.now();
  while (Date.now() < end) {
    if (busy.size > 0 || !(await isLive(page)) || (await page.locator(":is(.animate-pulse, .ds-skeleton):visible").count()) > 0) quietSince = Date.now();
    if (Date.now() - quietSince > 500) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

/**
 * Opens a page the way a person would and lists everything wrong with it.
 * A page with problems is opened again, and only what is wrong both times
 * counts, so a slow moment on a busy computer doesn't fail the test.
 */
export async function visit(page: Page, path: string, alsoCheck?: () => Promise<string[]>): Promise<Visit> {
  const first = await open(page, path, alsoCheck);
  if (first.problems.length === 0) return first;
  const second = await open(page, path, alsoCheck);
  return { ...second, problems: second.problems.filter((problem) => first.problems.includes(problem)) };
}

async function open(page: Page, path: string, alsoCheck?: () => Promise<string[]>): Promise<Visit> {
  const problems: string[] = [];
  const onCrash = (error: Error) => problems.push(`script error: ${error.message.split("\n")[0]}`);
  const onResponse = (res: Response) => {
    const url = new URL(res.url());
    // A refusal while the page loads means it asked for something this person can't have.
    if (res.status() >= 400 && isData(res.url())) {
      problems.push(`${res.status()} from ${res.request().method()} ${url.pathname}`);
    }
  };
  const busy = new Set<Request>();
  const onStart = (request: Request) => { if (isData(request.url())) busy.add(request); };
  const onEnd = (request: Request) => { busy.delete(request); };
  page.on("pageerror", onCrash);
  page.on("response", onResponse);
  page.on("request", onStart);
  page.on("requestfinished", onEnd);
  page.on("requestfailed", onEnd);
  let heading = "";
  let text = "";
  try {
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    if (res && res.status() >= 400) problems.push(`the page answered ${res.status()}`);
    const done = await settled(page, busy);
    heading = (await page.locator("h1:visible").allInnerTexts()).join(" / ");
    text = await page.locator("body").innerText();
    if (!heading) problems.push("has no main heading");
    if (/This page didn't load/.test(text)) problems.push("crashed");
    if (!done) problems.push(`still loading after ${LONGEST_WAIT / 1000} seconds`);
    problems.push(...textProblems(text));
    if (alsoCheck) problems.push(...(await alsoCheck()));
  } catch (error) {
    problems.push(`didn't open: ${(error as Error).message.split("\n")[0]}`);
  } finally {
    page.off("pageerror", onCrash);
    page.off("response", onResponse);
    page.off("request", onStart);
    page.off("requestfinished", onEnd);
    page.off("requestfailed", onEnd);
  }
  return { path, heading, text, problems: [...new Set(problems)] };
}

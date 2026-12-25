/** Drives the real app in Chrome and writes what it sees to a GIF, with a caption bar and a drawn pointer. */
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { signInCookies } from "./demo-group.mjs";

const SCREEN = { width: 1280, height: 800 };
const WIDTH = 960;
const HEIGHT = 600;
const BAR = 56;
const SCALE = WIDTH / SCREEN.width;
const TOTAL = HEIGHT + BAR;

const xml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const pointer = (pressed) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60">
  ${pressed ? '<circle cx="24" cy="24" r="18" fill="#f59e0b" fill-opacity=".35" stroke="#f59e0b" stroke-width="3"/>' : ""}
  <path d="M24 22v24l6-6 4 9 4-2-4-9h8z" fill="#111" stroke="#fff" stroke-width="2"/></svg>`);

const clamp = (value, max) => Math.round(Math.max(0, Math.min(max, value)));

export class Recorder {
  frames = [];
  delays = [];
  /** Where each caption starts: [frame, whose screen, caption]. The player page uses them. */
  steps = [];
  at = [WIDTH / 2, HEIGHT / 2];
  who = { name: "", color: "#334155" };
  caption = "";

  constructor(baseURL) { this.baseURL = baseURL; }

  async start() { this.browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome" }); }

  /** A clean browser for this person. Without an email they are signed out. */
  async as(name, color, email) {
    this.who = { name, color };
    this.at = [WIDTH / 2, HEIGHT / 2];
    await this.context?.close();
    this.context = await this.browser.newContext({ viewport: SCREEN, baseURL: this.baseURL, reducedMotion: "reduce", colorScheme: "dark" });
    if (email) await this.context.addCookies(await signInCookies(email, this.baseURL));
    this.page = await this.context.newPage();
    this.busy = new Set();
    const isData = (request) => /^\/(api|rest|auth)\//.test(new URL(request.url()).pathname);
    this.page.on("request", (request) => { if (isData(request)) this.busy.add(request); });
    for (const over of ["requestfinished", "requestfailed"]) this.page.on(over, (request) => this.busy.delete(request));
    this.page.on("framenavigated", (frame) => { if (frame === this.page.mainFrame()) this.busy.clear(); });
    return this.page;
  }

  say(caption) { this.caption = caption; }

  /** The page is live, has its data and shows no grey placeholders. */
  async settle() {
    let quiet = 0;
    for (let i = 0; i < 150 && quiet < 4; i++) {
      const ready = await this.page.evaluate(() => {
        const heading = document.querySelector("h1");
        return Boolean(heading && Object.keys(heading).some((key) => key.startsWith("__react"))
          && !document.querySelector(".animate-pulse, .animate-spin, .ds-skeleton"));
      }).catch(() => false);
      quiet = ready && this.busy.size === 0 ? quiet + 1 : 0;
      await this.page.waitForTimeout(120);
    }
  }

  async open(path, caption, hold = 1700) {
    this.say(caption);
    await this.page.goto(path);
    await this.settle();
    await this.hold(hold);
  }

  async picture() { return sharp(await this.page.screenshot()).resize(WIDTH, HEIGHT).png().toBuffer(); }

  async add(picture, ms, pressed = false) {
    const last = this.steps.at(-1);
    if (last?.[1] !== this.who.name || last?.[2] !== this.caption) this.steps.push([this.frames.length, this.who.name, this.caption]);
    const badge = this.who.name.length * 9 + 28;
    const bar = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${BAR}">
      <rect width="${WIDTH}" height="${BAR}" fill="#0f172a"/><rect x="14" y="13" rx="15" width="${badge}" height="30" fill="${this.who.color}"/>
      <text x="${14 + badge / 2}" y="33" text-anchor="middle" font-family="Helvetica, Arial" font-weight="bold" font-size="15" fill="#fff">${xml(this.who.name)}</text>
      <text x="${badge + 30}" y="34" font-family="Helvetica, Arial" font-size="17" fill="#fff">${xml(this.caption)}</text></svg>`);
    const page = await sharp(picture)
      .composite([{ input: pointer(pressed), left: clamp(this.at[0] - 24, WIDTH - 60), top: clamp(this.at[1] - 24, HEIGHT - 60) }])
      .png().toBuffer();
    this.frames.push(await sharp({ create: { width: WIDTH, height: TOTAL, channels: 3, background: "#0f172a" } })
      .composite([{ input: bar, left: 0, top: 0 }, { input: page, left: 0, top: BAR }]).png().toBuffer());
    this.delays.push(ms);
  }

  async hold(ms = 1500) { await this.add(await this.picture(), ms); }

  async moveTo(target) {
    await target.waitFor();
    // In the middle of the screen, so the picture shows what is around it.
    await target.evaluate((el) => {
      const box = el.getBoundingClientRect();
      if (box.top < 60 || box.bottom > innerHeight - 60) el.scrollIntoView({ block: "center" });
    });
    await this.page.waitForTimeout(80);
    const box = await target.boundingBox();
    if (!box) throw new Error(`Not on screen: ${target}`);
    const to = [(box.x + Math.min(box.width / 2, 300)) * SCALE, (box.y + box.height / 2) * SCALE];
    const from = this.at;
    const picture = await this.picture();
    for (const part of [0.35, 0.7, 0.92]) {
      this.at = [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part];
      await this.add(picture, 60);
    }
    this.at = to;
    await this.add(picture, 300);
    return picture;
  }

  async click(target, hold = 1100) {
    const picture = await this.moveTo(target);
    await this.add(picture, 280, true);
    await target.click();
    await this.settle();
    await this.page.waitForTimeout(250);
    await this.hold(hold);
  }

  async type(target, value, hold = 600) {
    await this.moveTo(target);
    const steps = Math.min(4, value.length);
    for (let i = 1; i <= steps; i++) {
      await target.fill(value.slice(0, Math.ceil((value.length * i) / steps)));
      await this.hold(i === steps ? hold : 120);
    }
  }

  /** For dates and lists, which can't be filled a letter at a time. */
  async set(target, value, hold = 700) {
    const picture = await this.moveTo(target);
    await this.add(picture, 200, true);
    if (await target.evaluate((el) => el.tagName === "SELECT")) await target.selectOption(value);
    else await target.fill(value);
    await this.page.waitForTimeout(250);
    await this.hold(hold);
  }

  async attach(near, input, file) {
    await this.moveTo(near);
    await input.setInputFiles(file);
    await this.page.waitForTimeout(300);
    await this.hold(1200);
  }

  async stop() { await this.browser?.close(); }

  async save(file) {
    const raw = Buffer.concat(await Promise.all(this.frames.map((frame) => sharp(frame).removeAlpha().raw().toBuffer())));
    await sharp(raw, { raw: { width: WIDTH, height: TOTAL * this.frames.length, channels: 3, pageHeight: TOTAL }, limitInputPixels: false })
      .gif({ delay: this.delays, loop: 0, colours: 128, dither: 0, effort: 7 }).toFile(file);
    return Math.round(this.delays.reduce((a, b) => a + b, 0) / 1000);
  }
}

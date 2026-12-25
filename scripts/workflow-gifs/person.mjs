/** A Recorder that speaks in roles and labels, and notes anything the app refuses. */
import { mkdirSync } from "node:fs";
import { Recorder } from "./recorder.mjs";
import { demoEmail } from "./demo-group.mjs";
import { PEOPLE } from "./jobs.mjs";

const STAFF = new Set(["alumni", "parent", "university_admin", "campus_rec_admin", "advisor"]);
const color = (role) => (role === "general_member" || role === "player" ? "#2563eb" : STAFF.has(role) ? "#7c3aed" : "#15803d");
const label = (name) => (typeof name === "string" && name.startsWith("/") ? new RegExp(name.slice(1, -1), "i") : name);

export class Person extends Recorder {
  problems = [];
  /** Off camera: the steps are done, but nothing is drawn. */
  quiet = false;

  constructor(baseURL, { key, shots }) {
    super(baseURL);
    this.key = key;
    this.shots = shots;
    if (shots) mkdirSync(shots, { recursive: true });
  }

  async play(role) {
    const [name, title] = PEOPLE[role];
    return this.as(title, color(role), demoEmail(this.key, name));
  }

  async as(...who) {
    const page = await super.as(...who);
    page.on("response", async (response) => {
      const { pathname } = new URL(response.url());
      if (response.status() < 400 || !/^\/(api|rest|auth)\//.test(pathname)) return;
      const said = await response.text().catch(() => "");
      this.problems.push(`${response.status()} ${response.request().method()} ${pathname} ${said.slice(0, 140)}`);
    });
    page.on("pageerror", (error) => this.problems.push(`crash: ${error.message.slice(0, 160)}`));
    page.on("dialog", (dialog) => dialog.accept());
    return page;
  }

  get dialog() { return this.page.getByRole("dialog").last(); }
  async scope() { return (await this.page.getByRole("dialog").count()) ? this.dialog : this.page; }

  async add(...args) { if (!this.quiet && !this.shots) await super.add(...args); }
  async moveTo(target) { if (!this.quiet && !this.shots) return super.moveTo(target); await target.waitFor({ timeout: 8000 }); }

  async press(name, caption, { page, main } = {}) {
    this.say(caption);
    const scope = main ? this.page.getByRole("main").last() : page ? this.page : await this.scope();
    const options = typeof name === "string" ? { name, exact: true } : { name };
    const target = ["button", "link", "tab", "menuitem"].map((role) => scope.getByRole(role, options)).reduce((a, b) => a.or(b)).filter({ visible: true }).first();
    await target.waitFor({ timeout: 8000 }).catch(() => { throw new Error(`Nothing to press called ${name}`); });
    await this.click(target, 700);
  }

  async pick(target, option, caption) {
    this.say(caption);
    await target.waitFor({ timeout: 8000 });
    await this.set(target, typeof option === "string" ? { label: option } : option);
  }

  async fill(fields, caption) {
    this.say(caption);
    for (const [name, value] of Object.entries(fields)) {
      const target = (await this.scope()).getByLabel(label(name), { exact: !(label(name) instanceof RegExp) }).filter({ visible: true }).first();
      await target.waitFor({ timeout: 8000 }).catch(() => { throw new Error(`No field called ${name}`); });
      const kind = await target.evaluate((el) => `${el.tagName}:${el.type ?? ""}`);
      if (kind.startsWith("SELECT")) await this.set(target, typeof value === "string" ? { label: value } : value, 350);
      else if (/checkbox|radio/.test(kind)) await this.click(target, 350);
      else if (/date/.test(kind)) await this.set(target, value, 350);
      else await this.type(target, value, 350);
    }
  }

  /** The result the person came for. Without it the job has failed. */
  async see(text, caption) {
    this.say(caption);
    const found = this.page.getByText(text).filter({ visible: true }).first();
    await found.waitFor({ timeout: 8000 }).catch(() => { throw new Error(`Never saw ${text}`); });
    await this.settle();
    await found.scrollIntoViewIfNeeded().catch(() => {});
    if (this.shots && !this.quiet) await this.page.screenshot({ path: `${this.shots}/${this.file}-${String(++this.taken).padStart(2, "0")}.png` });
    await this.hold(2600);
  }
}

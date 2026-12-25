#!/usr/bin/env node
/**
 * Does every person's jobs in the real app. With --check it only checks them and saves a picture of each
 * result in test-results/jobs. Without it, each job that works is saved as workflows/<role>/<task>/<kind>.gif.
 */
import { mkdirSync, statSync } from "node:fs";
import { assertLocal, makeGroup, removeDemo } from "./demo-group.mjs";
import { GROUPS, JOBS, PEOPLE } from "./jobs.mjs";
import { Person } from "./person.mjs";
import { WORKFLOWS } from "./workflows.mjs";
import { writeIndex } from "./index-page.mjs";

const baseURL = process.env.BROWSER_TEST_URL ?? "http://localhost:3000";
assertLocal(baseURL);
const args = process.argv.slice(2);
const check = args.includes("--check");
const asked = args.filter((arg) => !arg.startsWith("--"));
const dashed = (role) => role.replaceAll("_", "-");
const nameOf = (job) => `${dashed(job.role)}/${job.task}/${job.kind}`;
const waiting = JOBS.filter((job) => !asked.length || asked.some((part) => nameOf(job).includes(part)));
const byName = (name, kind) => JOBS.find((job) => job.run && `${job.role}/${job.task}` === name && job.kind === kind) ?? JOBS.find((job) => job.run && `${job.role}/${job.task}` === name);
const steps = {};
let failed = 0;

async function worker(number) {
  for (let job = waiting.shift(); job; job = waiting.shift()) {
    const key = `job${number}`;
    const person = new Person(baseURL, { key, shots: check ? "test-results/jobs" : null });
    person.file = nameOf(job).replaceAll("/", "_");
    person.taken = 0;
    const before = job.needs.map((name) => byName(name, job.kind));
    try {
      await removeDemo(key);
      if (job.workflow) {
        await person.start();
        await WORKFLOWS[job.workflow](person, key);
      } else {
      const member = job.kind === "team" ? "player" : "general_member";
      const cast = [...new Set(["owner", job.role, ...job.alsoThere, ...before.map((need) => need.role), member])];
      const people = cast.map((role) => [PEOPLE[role][0], role]);
      if (job.kind !== "team") people.push(["Jordan Lee", "general_member"]);
      else people.push(["Alex Rivera", "player"]);
      await makeGroup(key, GROUPS[job.kind], people);
      await person.start();
      person.quiet = true;
      for (const need of before) { await person.play(need.role); await need.run(person); }
      person.quiet = false;
      await person.play(job.role);
      await job.run(person);
      }
      if (person.problems.length) throw new Error(`It worked, but the app refused something`);
      if (check) console.log(`ok      ${nameOf(job)}`);
      else {
        const folder = `workflows/${dashed(job.role)}/${job.task}`;
        mkdirSync(folder, { recursive: true });
        const seconds = await person.save(`${folder}/${job.kind}.gif`);
        steps[`${nameOf(job)}.gif`] = person.steps;
        console.log(`saved   ${nameOf(job)}: ${seconds}s, ${Math.round(statSync(`${folder}/${job.kind}.gif`).size / 1000)} KB`);
      }
    } catch (error) {
      failed++;
      await person.page?.screenshot({ path: `test-results/FAILED-${person.file}.png` }).catch(() => {});
      console.log(`FAILED  ${nameOf(job)} at "${person.caption}"${person.quiet ? " (getting ready)" : ""}: ${error.message.split("\n")[0].slice(0, 200)}${[...new Set(person.problems)].map((p) => `\n          ${p}`).join("")}`);
    } finally {
      await person.stop();
      await removeDemo(key).catch((error) => console.log(`${nameOf(job)}: ${error.message}`));
    }
  }
}
const total = waiting.length;
await Promise.all(Array.from({ length: Number(process.env.BROWSER_WORKERS ?? 2) }, (_, i) => worker(i + 1)));
if (!check) writeIndex(steps);
console.log(`${total - failed} of ${total} jobs work`);
process.exitCode = failed ? 1 : 0;

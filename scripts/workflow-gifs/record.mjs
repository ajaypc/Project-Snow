#!/usr/bin/env node
/** Records the GIFs in docs/workflows. See docs/workflows/README.md. */
import { statSync } from "node:fs";
import { Recorder } from "./recorder.mjs";
import { assertLocal, removeDemo } from "./demo-group.mjs";
import { WORKFLOWS } from "./workflows.mjs";

const baseURL = process.env.BROWSER_TEST_URL ?? "http://localhost:3000";
assertLocal(baseURL);

const asked = process.argv.slice(2);
const unknown = asked.filter((name) => !WORKFLOWS[name]);
if (unknown.length) {
  console.error(`No workflow called ${unknown.join(", ")}. Choose from: ${Object.keys(WORKFLOWS).join(", ")}`);
  process.exit(1);
}

const waiting = asked.length ? asked : Object.keys(WORKFLOWS);
async function worker() {
  for (let name = waiting.shift(); name; name = waiting.shift()) {
    const recorder = new Recorder(baseURL);
    try {
      await removeDemo(name);
      await recorder.start();
      await WORKFLOWS[name](recorder, name);
      const file = `docs/workflows/${name}.gif`;
      const seconds = await recorder.save(file);
      console.log(`${name}: ${seconds}s, ${(statSync(file).size / 1e6).toFixed(1)} MB`);
    } catch (error) {
      process.exitCode = 1;
      await recorder.page?.screenshot({ path: `test-results/${name}.png` }).catch(() => {});
      console.error(`${name}: failed at "${recorder.caption}"\n  ${error.message.split("\n").slice(0, 8).join("\n  ")}\n  Screen: test-results/${name}.png`);
    } finally {
      await recorder.stop();
      await removeDemo(name).catch((error) => { process.exitCode = 1; console.error(`${name}: ${error.message}`); });
    }
  }
}
await Promise.all(Array.from({ length: Number(process.env.BROWSER_WORKERS ?? 2) }, worker));

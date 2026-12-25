import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { readGif } from "../../workflows/gif.js";

type Item = { id: string; file: string; steps: Array<[number, string, string]> };
const list: Item[] = JSON.parse(readFileSync("workflows/workflows.json", "utf8"));

describe("the workflow player", () => {
  it("draws the same pictures as the GIF, forwards and back", async () => {
    const { file } = list.find((item) => item.id === "treasurer-make-a-budget-club")!;
    const gif = readGif(new Uint8Array(readFileSync(`workflows/${file}`)));
    const last = gif.frames.length - 1;
    for (const page of [0, last, Math.floor(last / 2)]) {
      const real = await sharp(`workflows/${file}`, { page }).ensureAlpha().raw().toBuffer();
      expect(Buffer.compare(Buffer.from(gif.draw(page)), real)).toBe(0);
    }
  });
  it("has steps in order for every recording", () => {
    expect(new Set(list.map((item) => item.id)).size).toBe(list.length);
    for (const { file, steps } of list) {
      expect(existsSync(`workflows/${file}`), file).toBe(true);
      const { frames } = readGif(new Uint8Array(readFileSync(`workflows/${file}`)));
      expect(steps[0][0], file).toBe(0);
      steps.forEach(([frame, who, says], i) => {
        expect(who && says, file).toBeTruthy();
        expect(frame > (steps[i - 1]?.[0] ?? -1) && frame < frames.length, file).toBe(true);
      });
    }
  });
});

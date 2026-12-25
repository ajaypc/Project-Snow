import { colorsForCampus } from "@/lib/chapter-theme";
import { getUniversityById } from "@/lib/university-colors";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isLoading } from "@/components/providers/request-code-notice";
import { recentFailure, rememberFailure } from "@/lib/client/last-failure";
import { councilLabel } from "@/lib/council-options";
import { shownTags, tagsWithType } from "@/lib/task-config";
import { counted } from "@/lib/utils";
import tailwind from "../../tailwind.config";

describe("a failed request's code", () => {
  it("pops up for something the person did, not for data a page loads by itself", () => {
    expect(isLoading(["/api/events/1/rotating-ticket"])).toBe(true);
    expect(isLoading(["/api/tasks", { method: "get" }])).toBe(true);
    expect(isLoading(["/api/tasks", { method: "POST" }])).toBe(false);
    expect(isLoading([new Request("http://app.test/api/tasks", { method: "DELETE" })])).toBe(false);
  });
  it("goes with the message on the page only while it is recent", () => {
    rememberFailure("4k7m2x9p", 1000);
    expect(recentFailure(5000)).toBe("4k7m2x9p");
    expect(recentFailure(60_000)).toBeNull();
  });
});

it("a task's stored type is not shown as a tag", () => {
  expect(shownTags(tagsWithType(["formal"], "administrative"))).toEqual(["formal"]);
  expect(shownTags(null)).toEqual([]);
});

it("a council shows its name, not its stored code", () => {
  expect(councilLabel("mga")).toBe("MGC (Multicultural Greek Council)");
  expect(councilLabel("Big 12")).toBe("Big 12");
  expect(councilLabel("")).toBeNull();
});

it("counts read as a person would say them", () => {
  expect(counted(1, "player")).toBe("1 player");
  expect(counted(2, "player")).toBe("2 players");
  expect(counted(0, "person", "people")).toBe("0 people");
});

/** A colour Tailwind doesn't know makes no style at all: "Charge players" was there, but nobody could see it. */
it("every team, chapter and club button colour exists", () => {
  const colors = tailwind.theme!.extend!.colors as Record<string, Record<string, string>>;
  const missing = new Set<string>();
  const files = ["app", "components"].flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => `${dir}/${f}`));
  expect(files.length).toBeGreaterThan(300);
  for (const file of files) {
    for (const [, name, shade] of readFileSync(file, "utf8").matchAll(/\bbg-(sports|greek|club)-(\d+)\b/g)) {
      if (!colors[name]?.[shade]) missing.add(`${name}-${shade} in ${file}`);
    }
  }
  expect([...missing]).toEqual([]);
});

describe("a new group picks its campus", () => {
  const stock = { primary: "#004225", secondary: "#0B1F3A" };
  const tamu = getUniversityById("texas-am");
  it("starts in the campus colors", () => {
    expect(colorsForCampus(stock, tamu)).toEqual({ primary: "#500000", secondary: "#FFFFFF" });
    expect(colorsForCampus(stock, tamu, { id: "custom" }).primary).toBe("#500000");
  });
  it("keeps its national group's color, and changes nothing for an unlisted campus", () => {
    expect(colorsForCampus({ primary: "#00498F", secondary: "#FFD700" }, tamu, { id: "alpha-epsilon-pi" }).primary).toBe("#00498F");
    expect(colorsForCampus(stock, undefined)).toEqual(stock);
  });
});

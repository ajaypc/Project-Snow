import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PointsSystemOverview } from "@/components/points/points-system-overview";

const entry = (id: string, member_id: string, points: number, entry_type = "earned") => ({
  id, member_id, points, entry_type, reason: "Chapter meeting", created_at: "2026-12-01T18:00:00Z",
});

describe("points overview", () => {
  it("shows a member their own total, though they never get the leaderboard", () => {
    const html = renderToStaticMarkup(
      createElement(PointsSystemOverview, {
        rules: [],
        leaderboard: [],
        entries: [entry("a", "me", 10), entry("b", "me", 5), entry("c", "me", 3, "deduction"), entry("d", "someone", 40)],
        eligibilityMin: 20,
        currentMemberId: "me",
      }),
    );
    expect(html.replace(/<[^>]+>/g, "|")).toMatch(/Total points\|+12\|/);
  });
});

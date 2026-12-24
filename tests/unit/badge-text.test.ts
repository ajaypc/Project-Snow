import { describe, expect, it } from "vitest";
import { readable } from "@/components/ui/badge";

describe("badge text", () => {
  it.each([
    ["in_progress", "In progress"],
    ["new_member", "New member"],
    ["open", "Open"],
    ["In Progress", "In Progress"],
    ["Paid up", "Paid up"],
    ["2 waiting", "2 waiting"],
    ["PR/Social Media Chair", "PR/Social Media Chair"],
  ])("%s reads as %s", (stored, shown) => expect(readable(stored)).toBe(shown));
});

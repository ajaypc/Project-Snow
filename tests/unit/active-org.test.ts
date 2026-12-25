import { describe, expect, it } from "vitest";
import { activeOrgFirst, resolveActiveOrgId } from "@/lib/active-org-client";

const fraternity = { id: "frat" };
const club = { id: "club" };

describe("the sidebar and the page show the same group", () => {
  it("puts the page's group first, whatever order the groups came in", () => {
    // Fresh login, no group picked yet: the page takes the first membership.
    const active = resolveActiveOrgId([{ org_id: "club" }, { org_id: "frat" }], null);
    expect(activeOrgFirst([fraternity, club], active)[0]).toBe(club);
    expect(activeOrgFirst([club, fraternity], active)[0]).toBe(club);
  });

  it("ignores a picked group the person is no longer in", () => {
    expect(resolveActiveOrgId([{ org_id: "club" }], "frat")).toBe("club");
  });

  it("leaves the list alone when there is no active group", () => {
    expect(activeOrgFirst([fraternity, club], null)).toEqual([fraternity, club]);
  });
});

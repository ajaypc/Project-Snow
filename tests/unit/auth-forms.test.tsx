// @vitest-environment jsdom
/** The sign-in forms say what is wrong, and send nothing until it is fixed. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/login",
}));
vi.mock("@/components/auth/oauth-buttons", () => ({ OAuthButtons: () => null }));
vi.mock("@/components/auth/supabase-config-alert", () => ({ SupabaseConfigAlert: () => null }));

const loadPage = (page: string) => import(`../../app/(auth)/${page}/page.tsx`);
// Loading a page can take seconds on a busy machine; do it before the timed tests.
beforeAll(async () => { await Promise.all(["login", "signup", "forgot-password"].map(loadPage)); }, 60_000);

const sent = vi.fn();
beforeEach(() => {
  sent.mockReset();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") sent(url, JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ authViaApi: true, ready: true, error: "stop here" }), { status: init?.method === "POST" ? 400 : 200 });
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** Fill every box on the page in order, then submit the form. */
async function submit(page: string, values: string[]) {
  const { default: Page } = await loadPage(page);
  const { container } = render(<Page />);
  const boxes = await waitFor(() => {
    const found = [...container.querySelectorAll<HTMLInputElement>("form input:not([type=checkbox]):not([type=hidden])")];
    expect(found.length).toBe(values.length);
    return found;
  });
  boxes.forEach((box, i) => fireEvent.change(box, { target: { value: values[i] } }));
  fireEvent.submit(container.querySelector("form")!);
}

describe("sign-in forms", () => {
  it("log in: a mistyped email is pointed out", async () => {
    await submit("login", ["not-an-email", "a-password"]);
    expect(await screen.findByText("Valid email required")).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
  });

  it("log in: a good email is sent", async () => {
    await submit("login", ["pat@example.test", "a-password"]);
    await waitFor(() => expect(sent).toHaveBeenCalledWith("/api/auth/signin", expect.objectContaining({ email: "pat@example.test" })));
  });

  it("sign up: every problem is pointed out at once", async () => {
    await submit("signup", ["P", "nope", "short", "short"]);
    for (const text of ["Name required", "Valid email required", "Password must be at least 8 characters"]) {
      expect(await screen.findByText(text)).toBeTruthy();
    }
    expect(sent).not.toHaveBeenCalled();
  });

  it("sign up: passwords that differ are pointed out", async () => {
    await submit("signup", ["Pat Doe", "pat@example.test", "long-enough", "different"]);
    expect(await screen.findByText("Passwords don't match")).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
  });

  it("forgot password: a mistyped email is pointed out", async () => {
    await submit("forgot-password", ["nope"]);
    expect(await screen.findByText("Valid email required")).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
  });
});

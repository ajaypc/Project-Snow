// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuditLogList } from "@/components/admin/audit-log-list";
import { auditActionLabel, auditAmount } from "@/lib/audit-log";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const entry = (id: string, label: string, over = {}) => ({ id, label, actor: "Sam Lee", amount: null, created_at: `2026-12-01T10:00:0${id}+00:00`, ...over });

it("reads codes as words", () => {
  expect(auditActionLabel("payment_refunded")).toBe("Payment refunded");
  expect(auditActionLabel("stage_changed")).toBe("Recruit moved to another stage");
});

it("gives every amount in dollars", () => {
  expect(auditAmount("payment_received", { amount: 4000 })).toBe(40);
  expect(auditAmount("payment_refunded", { amount: 40 })).toBe(40);
  expect(auditAmount("member_created", { amount: "40" })).toBeNull();
  expect(auditAmount("member_created", null)).toBeNull();
});

it("shows who did what, and goes back past the first page", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ entries: [entry("3", "Payment refunded", { amount: 40 }), entry("2", "Payment received", { actor: null })], more: true }))
    .mockResolvedValueOnce(Response.json({ entries: [entry("1", "Member created")], more: false }));
  vi.stubGlobal("fetch", fetchMock);
  render(<AuditLogList orgId="org" />);
  expect((await screen.findByText(/Payment refunded/)).textContent).toBe("Payment refunded ($40) by Sam Lee");
  expect(screen.getByText(/Payment received/).textContent).toBe("Payment received by the system");

  fireEvent.click(screen.getByRole("button", { name: "Show older" }));
  await screen.findByText(/Member created/);
  expect(screen.getByText(/Payment refunded/)).toBeTruthy();
  const asked = new URL(String(fetchMock.mock.calls[1][0]), "http://app.test").searchParams;
  expect([asked.get("before"), asked.get("before_id")]).toEqual(["2026-12-01T10:00:02+00:00", "2"]);
  expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
});

it("says so when it can't load, and tries again", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response("{}", { status: 500 }))
    .mockResolvedValueOnce(Response.json({ entries: [], more: false })));
  render(<AuditLogList orgId="org" />);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByText("Nothing recorded yet.")).toBeTruthy());
});

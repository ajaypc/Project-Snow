import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { plainError } from "@/lib/api/plain-error";
import { REQUEST_ID_HEADER } from "@/lib/request-id";

/**
 * Writes an error to the server log. Row values (`details`) are left out:
 * they can hold names, emails and phone numbers. The request's code is added,
 * which finds the person, chapter and page in the `[request]` line.
 */
export function logError(where: string, error: unknown): void {
  const e = (error && typeof error === "object" ? error : { message: String(error) }) as Record<string, unknown>;
  const detail = error instanceof Error ? error : { code: e.code, message: e.message, hint: e.hint };
  const write = (id?: string | null) => console.error(`[api] ${where}${id ? ` (request ${id})` : ""}`, detail);
  try {
    void headers().then((h) => write(h.get(REQUEST_ID_HEADER)), () => write());
  } catch {
    write(); // Not inside a request, such as in a test.
  }
}

/**
 * The one way a route answers when the database refuses or fails: the detail
 * goes to the log and the person gets a plain sentence.
 *
 *   const { data, error } = await supabase.from("payments").select("id");
 *   if (error) return dbError(error, { where: "payments.list", fallback: "Couldn't load dues. Try again." });
 *
 * Inside `orgRoute`, `userRoute` and `publicRoute`, `if (error) throw error;`
 * does the same with the general sentence.
 */
export function dbError(error: unknown, options: { where: string; fallback?: string }): NextResponse {
  logError(options.where, error);
  const { message, status } = plainError(error, options.fallback);
  return NextResponse.json({ error: message }, { status });
}

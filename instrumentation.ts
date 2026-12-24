import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startRequestLog } = await import("@/lib/request-log");
    startRequestLog();
  }
}

/** A page or route that crashed. `code` is what the error screen shows; Next logs the error itself beside it. */
export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { requestFacts } = await import("@/lib/request-log");
    const { REQUEST_ID_HEADER } = await import("@/lib/request-id");
    const code = (error as { digest?: string } | null)?.digest;
    console.error(`[crash] ${JSON.stringify({
      id: request.headers[REQUEST_ID_HEADER],
      code,
      method: request.method,
      ...requestFacts(request.path, request.headers),
    })}`);
  }
};

import { diagnosticMessages, parseDiagnosticReport } from "../../shared/src/diagnosticReport";

const REPORT_TTL_SECONDS = 30 * 24 * 60 * 60;
const BODY_LIMIT = 1024;
const BUILD_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export interface DiagnosticReportBindings {
  RELAY_CANONICAL_ORIGIN?: string;
  DIAGNOSTIC_REPORTS?: Pick<KVNamespace, "put">;
  DIAGNOSTIC_RATE_LIMIT?: RateLimit;
  DIAGNOSTIC_BUILD?: Pick<WorkerVersionMetadata, "id">;
}

function response(status: number, allow?: string) {
  const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  if (allow) headers.set("Allow", allow);
  return new Response(null, { status, headers });
}

async function readReport(request: Request): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") ?? "")) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const timeout = AbortSignal.timeout(3_000);
  const cancel = () => { void reader.cancel().catch(() => {}); };
  timeout.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
  let bytes = 0;
  let json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > BODY_LIMIT) { cancel(); return null; }
      json += decoder.decode(value, { stream: true });
    }
    return timeout.aborted ? null : JSON.parse(json + decoder.decode()) as unknown;
  } catch {
    cancel();
    return null;
  } finally {
    timeout.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

export async function receiveDiagnosticReport(request: Request, url: URL, env: DiagnosticReportBindings) {
  const { DIAGNOSTIC_REPORTS: store, DIAGNOSTIC_RATE_LIMIT: rate, DIAGNOSTIC_BUILD: version, RELAY_CANONICAL_ORIGIN: canonical } = env;
  if (!store || !rate || !version || !BUILD_ID.test(version.id) || !canonical) return response(404);
  if (request.method !== "POST") return response(405, "POST");
  const source = request.headers.get("Sec-Fetch-Site");
  if (url.protocol !== "https:" || url.origin !== canonical || request.headers.get("Origin") !== canonical ||
      (source !== null && source !== "same-origin")) return response(403);

  try {
    // A shared edge quota bounds storage work without looking up or retaining a network identifier.
    if (!(await rate.limit({ key: "app-diagnostic-report" })).success) return response(429);
    const report = parseDiagnosticReport(await readReport(request));
    if (!report) return response(400);
    await store.put(crypto.randomUUID(), JSON.stringify({ ...report, message: diagnosticMessages[report.category], build: version.id }),
      { expirationTtl: REPORT_TTL_SECONDS });
    return response(204);
  } catch {
    return response(503);
  }
}

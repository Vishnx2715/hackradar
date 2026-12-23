import { jsonInput, problem } from "../../security.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { readCache, synchronize } from "../../sync.js";
import { type Cache } from "../../feed.js";

const response = ({ report, events }: Cache, result = "cached") =>
  Response.json(
    {
      report,
      events,
      result,
      status: report.status || (report.attempt ? "PARTIAL_SUCCESS" : "NEVER_CHECKED"),
      lastAttemptAt: report.attempt || "",
      lastSuccessAt: report.success || "",
      lastSuccessfulDiscoveryAt: report.lastSuccessfulDiscoveryAt || "",
      nextEligibleAt: report.nextEligibleAt || 0,
      retryAfterMs: report.retryAfterMs || 0,
      checkedCount: report.scanned,
      verifiedCount: report.verified,
      newCount: report.added,
      failedCount: report.unavailable,
      deferredCount: report.deferred || 0,
      durationMs: report.durationMs || 0,
      sources: report.sources || {},
    },
    { headers: { "Cache-Control": "no-store" } },
  );
export async function GET(request: Request) {
  if (!(await getSessionUser(request))) return unauthorizedResponse();
  return response((await readCache()).cache);
}
export async function POST(request: Request) {
  if (!(await getSessionUser(request))) return unauthorizedResponse();
  const body = await jsonInput(request, 128);
  if (body instanceof Response) return body;
  if (Object.keys(body).length) return problem(400, "Expected empty object.");
  const { cache, result } = await synchronize(
    new URL(request.url).searchParams.get("manual") === "1",
  );
  return response(cache, result);
}

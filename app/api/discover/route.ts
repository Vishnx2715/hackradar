import { jsonInput, problem } from "../../security.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { readCache, synchronize } from "../../sync.js";
import { type Cache } from "../../feed.js";
import { summarizeProviderHealth } from "../../discovery.js";

const response = (
  { report, events, verification, history, cursors, submissions }: Cache,
  result = "cached",
  eventId = "",
) => {
  const verificationSummary: Record<
    string,
    {
      eventStatus: string;
      availability: string;
      linkStatus: string;
      conflictCount: number;
      legacy?: boolean;
      updatedAt: string;
    }
  > = {};
  for (const [eid, vr] of Object.entries(verification || {})) {
    verificationSummary[eid] = {
      eventStatus: vr.eventStatus,
      availability: vr.availability,
      linkStatus: vr.linkStatus,
      conflictCount: vr.conflicts.filter((c) => c.status === "UNRESOLVED").length,
      legacy: vr.legacy,
      updatedAt: vr.updatedAt,
    };
  }
  return Response.json(
    {
      report,
      events,
      result,
      status:
        report.status || (report.attempt ? "PARTIAL_SUCCESS" : "NEVER_CHECKED"),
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
      cursors: cursors || {},
      submissionsCount: (submissions || []).filter((s) => s.status === "PENDING_REVIEW").length,
      providerHealth: summarizeProviderHealth(
        report.sources,
        cursors,
        Boolean(process.env.BRAVE_SEARCH_API_KEY),
      ),
      verificationSummary,
      ...(eventId
        ? {
            verificationDetail: verification?.[eventId] || null,
            verificationHistory: (history || []).filter(
              (h) => h.eventId === eventId,
            ),
          }
        : {}),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
};
export async function GET(request: Request) {
  if (!(await getSessionUser(request))) return unauthorizedResponse();
  const eventId = new URL(request.url).searchParams.get("eventId") || "";
  return response((await readCache()).cache, "cached", eventId);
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

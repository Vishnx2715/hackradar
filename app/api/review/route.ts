import { jsonInput, requireReviewer } from "../../security.js";
import { readCache, writeCache } from "../../sync.js";
import { nowIST, status } from "../../data.js";
import { applyReview, inventory } from "../../review.js";

const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(req: Request) {
  const denied = await requireReviewer(req);
  if (denied) return denied;
  const { revision, cache } = await readCache();
  const now = nowIST();
  return reply({
    revision,
    now,
    pending: cache.pending || [],
    tracked: inventory(cache)
      .filter((e) => status(e, now) !== "Closed")
      .sort((a, b) => (a.refreshed || "").localeCompare(b.refreshed || ""))
      .map((e) => ({
        id: e.id,
        name: e.name,
        link: e.link,
        source: e.source,
        registration: e.registration,
        deadline: e.deadline,
        time: e.time,
        submission: e.submission,
        submissionTime: e.submissionTime,
        start: e.start,
        end: e.end,
        refreshed: e.refreshed,
      })),
    format:
      "POST one object {id,link,confirmedOnOfficialPage:true,fields:{...}}. Use the exact id and link. New entries require official confirmation of registration (Open or Upcoming), mode (Online, Offline or Hybrid), eligibility, themes array, start, end, submission and submissionTime. Dates YYYY-MM-DD, times HH:mm IST. Supply only official changes to existing listings. Use windowOnly true for submission windows. Do not send credentials in JSON.",
  });
}
export async function POST(req: Request) {
  const denied = await requireReviewer(req);
  if (denied) return denied;
  const input = await jsonInput(req, 12000);
  if (input instanceof Response) return input;
  const { revision, cache } = await readCache();
  const next = applyReview(cache, input, nowIST());
  if (!next)
    return reply(
      {
        error:
          "Missing evidence, duplicate, invalid fields or unknown official URL.",
      },
      422,
    );
  if (!(await writeCache(revision, next)))
    return reply(
      { error: "Feed changed. Refresh the queue before retrying." },
      409,
    );
  return reply({
    revision: revision + 1,
    confirmed: next.events[0].id,
    checked: next.events[0].refreshed,
  });
}

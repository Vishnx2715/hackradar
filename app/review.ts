import { z } from "zod";
import { canonical, duplicate, schema, type Hack, status } from "./data.js";
import { starters } from "./catalog.js";
import { type Cache } from "./feed.js";
import { accept, safePost } from "./providers.js";
import {
  addEvidence,
  createEvidence,
  deriveEventStatus,
  legacyVerificationRecord,
  type EventVerificationRecord,
} from "./verification.js";
import { appendHistory, reconcileField } from "./conflicts.js";

const changes = schema.shape.events.element
  .pick({
    name: true,
    registration: true,
    city: true,
    country: true,
    venue: true,
    mode: true,
    eligibility: true,
    start: true,
    end: true,
    opens: true,
    deadline: true,
    time: true,
    submission: true,
    submissionTime: true,
    team: true,
    fees: true,
    prizes: true,
    themes: true,
    windowOnly: true,
  })
  .partial()
  .strict();
const review = z
  .object({
    id: z.string(),
    link: z.string(),
    confirmedOnOfficialPage: z.literal(true),
    fields: changes,
  })
  .strict();
export function inventory(cache: Cache) {
  const all = new Map(starters.map((e) => [canonical(e.link), e as Hack]));
  for (const e of cache.events) all.set(canonical(e.link), e);
  return [...all.values()];
}
// A trusted reviewer can confirm a pending directory result or update a known
// official listing. No URL, saved-state, personal data or notes can be supplied.
export function applyReview(cache: Cache, raw: unknown, now: string) {
  const input = review.safeParse(raw);
  if (!input.success) return;
  const rawFields =
    raw && typeof raw === "object" && "fields" in raw && raw.fields && typeof raw.fields === "object"
      ? (raw.fields as Record<string, unknown>)
      : {};
  // Zod v4 applies .default() inside .pick().partial(), so retain only fields explicitly provided.
  const suppliedFields = Object.fromEntries(
    Object.entries(input.data.fields).filter(([k]) => Object.hasOwn(rawFields, k)),
  ) as typeof input.data.fields;
  const { id, link } = input.data;
  const fields = suppliedFields;
  const records = inventory(cache);
  const previous = records.find((e) => e.id === id && e.link === link);
  const source =
    previous || cache.pending?.find((e) => e.id === id && e.link === link);
  if (
    !source ||
    (!previous &&
      (!safePost(link) ||
        cache.events.length >= 650 ||
        records.some((x) => x.id === id || x.link === link)))
  )
    return;
  if (
    !previous &&
    (!fields.eligibility?.trim() ||
      !fields.submission ||
      !fields.submissionTime ||
      !fields.registration ||
      !fields.start ||
      !fields.end ||
      !fields.mode ||
      !fields.themes?.length)
  )
    return;
  const result = schema.shape.events.element.safeParse({
    ...source,
    ...fields,
    verified: true,
    refreshed: now,
    checked: now.slice(0, 10),
    source: source.source || link,
  });
  if (!result.success) return;
  const e = result.data;
  if (
    !accept(e, now, !previous) ||
    duplicate(records, e) ||
    (!previous && status(e, now) !== e.registration)
  )
    return;
  const diff = Object.keys(fields).filter(
    (k) =>
      JSON.stringify(source[k as keyof Hack]) !==
      JSON.stringify(e[k as keyof Hack]),
  );
  const key = canonical(link),
    report = cache.report;
  const detail = !previous
    ? "New verified listing"
    : diff.length
      ? "Official update · " +
        diff
          .map((k) => k + " → " + String(e[k as keyof Hack] || "—"))
          .join(", ")
          .slice(0, 300)
      : "Official page checked";
  const evRecord: EventVerificationRecord = cache.verification?.[id] || {
    ...legacyVerificationRecord(source, now),
    legacy: false,
  };
  const evidence = createEvidence({
    sourceId: "manual:review",
    sourceUrl: source.source || link,
    sourceAuthority: "MANUAL_REVIEW",
    observedAt: now,
    verifiedAt: now,
    method: "reviewer-official-check",
    fields: Object.keys(fields),
    normalizedValues: fields as Record<string, unknown>,
  });
  evRecord.evidence = addEvidence(evRecord.evidence, evidence);
  let nextHistory = cache.history || [];
  for (const [k, v] of Object.entries(fields)) {
    const rec = reconcileField({
      eventId: id,
      field: k,
      existing: evRecord.fields[k],
      candidateValue: v,
      sourceUrl: source.source || link,
      sourceAuthority: "MANUAL_REVIEW",
      observedAt: now,
      method: "reviewer-official-check",
      evidenceRef: evidence.id,
      explicitSupersede: true,
    });
    evRecord.fields[k] = rec.nextField;
    if (rec.historyEntry) {
      nextHistory = appendHistory(nextHistory, rec.historyEntry);
    }
  }
  evRecord.eventStatus = deriveEventStatus(evRecord);
  evRecord.availability = "AVAILABLE";
  evRecord.linkStatus = "VERIFIED";
  evRecord.updatedAt = now;
  evRecord.legacy = false;

  const next: Cache = {
    ...cache,
    events: [e, ...cache.events.filter((x) => x.id !== id)],
    pending: cache.pending?.filter((x) => x.id !== id),
    verification: {
      ...(cache.verification || {}),
      [id]: evRecord,
    },
    history: nextHistory,
    report: {
      ...report,
      // Individual reviews never reset the 12-hour source refresh clock.
      alerts: report.alerts.filter((x) => x !== key),
      log: [{ at: now, name: e.name, detail }, ...report.log].slice(0, 40),
    },
  };
  return next;
}

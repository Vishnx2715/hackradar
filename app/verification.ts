import type { Hack } from "./data.js";

export const PARSER_VERSION = "2b2.1";

export type FieldVerificationStatus =
  | "VERIFIED"
  | "UNVERIFIED"
  | "MISSING"
  | "CONFLICTING"
  | "PENDING_REVIEW";

export type FreshnessStatus = "FRESH" | "STALE" | "NEVER_CHECKED";

export type AvailabilityStatus =
  | "AVAILABLE"
  | "TEMPORARILY_UNAVAILABLE"
  | "RESTRICTED"
  | "REMOVED"
  | "UNKNOWN";

export type LinkVerificationStatus =
  | "VERIFIED"
  | "UNVERIFIED"
  | "TEMPORARILY_UNAVAILABLE"
  | "RESTRICTED"
  | "CLOSED"
  | "BROKEN"
  | "PENDING_REVIEW";

export type EventVerificationStatus =
  | "VERIFIED"
  | "PARTIALLY_VERIFIED"
  | "PENDING_VERIFICATION"
  | "CONFLICTING"
  | "STALE"
  | "UNVERIFIED";

export type SourceAuthority =
  | "OFFICIAL_ORGANIZER"
  | "AUTHORIZED_REGISTRATION_PLATFORM"
  | "OFFICIAL_SUPPORTING_DOCUMENT"
  | "DISCOVERY_DIRECTORY"
  | "MANUAL_REVIEW";

export const SOURCE_AUTHORITY_RANK: Record<SourceAuthority, number> = {
  MANUAL_REVIEW: 5,
  OFFICIAL_ORGANIZER: 4,
  OFFICIAL_SUPPORTING_DOCUMENT: 4,
  AUTHORIZED_REGISTRATION_PLATFORM: 3,
  DISCOVERY_DIRECTORY: 1,
};

export type EvidenceRecord = {
  id: string;
  sourceId: string;
  sourceUrl: string;
  sourceAuthority: SourceAuthority;
  observedAt: string;
  verifiedAt?: string;
  method: string;
  fields: string[];
  normalizedValues: Record<string, unknown>;
  excerpt?: string;
  fingerprint: string;
  parserVersion: string;
};

export type FieldMeta = {
  value: unknown;
  verificationStatus: FieldVerificationStatus;
  sourceId?: string;
  sourceUrl?: string;
  sourceType?: SourceAuthority;
  checkedAt?: string;
  verifiedAt?: string;
  lastSuccessfulVerificationAt?: string;
  verificationMethod?: string;
  evidenceRef?: string;
  conflictStatus?: boolean;
  freshnessStatus: FreshnessStatus;
};

export type FieldConflict = {
  field: string;
  previousValue: unknown;
  candidateValue: unknown;
  existingSource: { url: string; authority: SourceAuthority; observedAt: string };
  candidateSource: { url: string; authority: SourceAuthority; observedAt: string };
  observedAt: string;
  status: "UNRESOLVED" | "RESOLVED" | "SUPERSEDED" | "IGNORED";
  reason: string;
};

export type EventVerificationRecord = {
  eventId: string;
  eventStatus: EventVerificationStatus;
  availability: AvailabilityStatus;
  linkStatus: LinkVerificationStatus;
  fields: Record<string, FieldMeta>;
  evidence: EvidenceRecord[];
  conflicts: FieldConflict[];
  legacy?: boolean;
  updatedAt: string;
};

export function fingerprint(input: unknown): string {
  const str = JSON.stringify(input);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function createEvidence(params: {
  sourceId: string;
  sourceUrl: string;
  sourceAuthority: SourceAuthority;
  observedAt: string;
  verifiedAt?: string;
  method: string;
  fields: string[];
  normalizedValues: Record<string, unknown>;
  excerpt?: string;
}): EvidenceRecord {
  const fp = fingerprint({
    u: params.sourceUrl,
    a: params.sourceAuthority,
    f: [...params.fields].sort(),
    v: params.normalizedValues,
  });
  return {
    id: `ev-${fp}`,
    sourceId: params.sourceId,
    sourceUrl: params.sourceUrl,
    sourceAuthority: params.sourceAuthority,
    observedAt: params.observedAt,
    verifiedAt: params.verifiedAt,
    method: params.method,
    fields: params.fields,
    normalizedValues: params.normalizedValues,
    excerpt: params.excerpt?.slice(0, 240),
    fingerprint: fp,
    parserVersion: PARSER_VERSION,
  };
}

// Deduplicate evidence records by content fingerprint and keep bounded storage.
export function addEvidence(
  existing: EvidenceRecord[],
  incoming: EvidenceRecord,
  maxRecords = 24,
): EvidenceRecord[] {
  const idx = existing.findIndex((e) => e.fingerprint === incoming.fingerprint);
  if (idx >= 0) {
    const next = existing.slice();
    next[idx] = {
      ...next[idx],
      observedAt: incoming.observedAt,
      verifiedAt: incoming.verifiedAt || next[idx].verifiedAt,
    };
    return next;
  }
  return [incoming, ...existing].slice(0, maxRecords);
}

export function isValidCalendarDate(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isDateOnly(date: string, time: string): boolean {
  return Boolean(date && !time);
}

export function validateSchedule(e: {
  start?: string;
  end?: string;
  deadline?: string;
  submission?: string;
}): { valid: boolean; reason?: string } {
  for (const [k, v] of Object.entries(e)) {
    if (v && !isValidCalendarDate(v)) {
      return { valid: false, reason: `Invalid calendar date for ${k}: ${v}` };
    }
  }
  if (e.start && e.end && e.start > e.end) {
    return { valid: false, reason: "Event start date is after end date." };
  }
  return { valid: true };
}

export type FeeClassification =
  | "Free"
  | "Paid"
  | "Refundable deposit"
  | "Per-person fee"
  | "Per-team fee"
  | "Unknown";

// Never infer "Free" from missing or blank fee information.
export function classifyFee(raw: string): FeeClassification {
  const t = (raw || "").trim().toLowerCase();
  if (!t || /^(unknown|tbd|n\/a|unspecified|-)$/.test(t)) return "Unknown";
  if (/refundable/.test(t)) return "Refundable deposit";
  if (/per[- ]?(person|member|participant|head)/.test(t)) return "Per-person fee";
  if (/per[- ]?team/.test(t)) return "Per-team fee";
  if (/\bfree\b|no (registration )?fee|₹\s*0\b|\$\s*0\b/.test(t)) return "Free";
  if (/₹|\$|€|£|inr|usd|paid|fee/.test(t)) return "Paid";
  return "Unknown";
}

export type PrizeClassification =
  | "Cash"
  | "Credits/Benefits"
  | "Merchandise/Perks"
  | "Mixed"
  | "Unspecified";

export function classifyPrize(raw: string): {
  kind: PrizeClassification;
  original: string;
} {
  const original = (raw || "").trim();
  const t = original.toLowerCase();
  if (!t || /^(unknown|tbd|n\/a|unspecified|-)$/.test(t)) {
    return { kind: "Unspecified", original };
  }
  const hasCredits = /credit|cloud|aws|azure|gcp|api|voucher|sponsor/.test(t);
  const hasMerch = /swag|merch|t-?shirt|goodies|certificate|internship/.test(t);
  // Do not treat dollar/rupee amounts attached to credits/vouchers as cash prizes.
  const withoutCreditAmounts = hasCredits
    ? t.replace(
        /(?:₹|\$|€|£|inr|usd)\s*[\d,.]+\s*(?:in\s+)?(?:[a-z0-9-]+\s+){0,2}(?:credits?|vouchers?)/gi,
        "",
      )
    : t;
  const hasCash = /\bcash\b|₹|\$|€|£|inr|usd|prize money/.test(
    withoutCreditAmounts,
  );
  if (hasCash && (hasCredits || hasMerch)) return { kind: "Mixed", original };
  if (hasCash) return { kind: "Cash", original };
  if (hasCredits) return { kind: "Credits/Benefits", original };
  if (hasMerch) return { kind: "Merchandise/Perks", original };
  return { kind: "Unspecified", original };
}

export function classifyLinkState(
  url: string,
  httpStatus?: number,
  bodyText = "",
): LinkVerificationStatus {
  if (!url || !/^https?:\/\/\S+$/i.test(url)) return "UNVERIFIED";
  if (typeof httpStatus === "number") {
    if (httpStatus === 401 || httpStatus === 403) return "RESTRICTED";
    if (httpStatus === 404 || httpStatus === 410) return "BROKEN";
    if (httpStatus === 408 || httpStatus === 429 || httpStatus >= 500) {
      return "TEMPORARILY_UNAVAILABLE";
    }
  }
  const t = bodyText.toLowerCase();
  if (/(sign in|log in|login required|authentication required)/.test(t)) {
    return "RESTRICTED";
  }
  if (
    /(registrations? (?:are |is )?closed|applications? (?:are |is )?closed|submissions? (?:have |has )?ended)/.test(
      t,
    )
  ) {
    return "CLOSED";
  }
  if (httpStatus === 200 && bodyText.trim().length > 0) return "VERIFIED";
  return "PENDING_REVIEW";
}

const wordNums: Record<string, string> = {
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
};

export function normalizeComparableValue(field: string, value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  if (field === "prizes") {
    return raw
      .toLowerCase()
      .replace(/₹/g, "inr")
      .replace(/[,\s]+/g, "")
      .replace(/\$/g, "usd");
  }
  if (field === "team") {
    let s = raw.toLowerCase();
    for (const [w, n] of Object.entries(wordNums)) {
      s = s.replace(new RegExp(`\\b${w}\\b`, "g"), n);
    }
    return s
      .replace(/\b(members?|participants?|people|team|size|of)\b/g, "")
      .replace(/\s*(?:–|—|-|to)\s*/g, "-")
      .replace(/\s+/g, " ")
      .trim();
  }
  if (field === "timestamp" || /At$/i.test(field)) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return String(ms);
  }
  return raw.toLowerCase().replace(/\s+/g, " ");
}

export function equivalentValues(
  field: string,
  a: unknown,
  b: unknown,
): boolean {
  return normalizeComparableValue(field, a) === normalizeComparableValue(field, b);
}

// Extract edition year (e.g. "2026" or "2027") from text or date strings.
function extractYears(text: string): string[] {
  return [...new Set(text.match(/\b20\d{2}\b/g) || [])];
}

export function validateEventIdentity(
  expected: { name: string; start?: string; end?: string; link?: string },
  candidate: { name: string; start?: string; end?: string; text?: string },
): { match: boolean; reason?: string } {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const expYears = extractYears(
    `${expected.name} ${expected.start || ""} ${expected.end || ""}`,
  );
  const candYears = extractYears(
    `${candidate.name} ${candidate.start || ""} ${candidate.end || ""} ${candidate.text || ""}`,
  );
  if (
    expYears.length > 0 &&
    candYears.length > 0 &&
    !expYears.some((y) => candYears.includes(y))
  ) {
    return {
      match: false,
      reason: `Edition year mismatch (expected ${expYears.join("/")}, observed ${candYears.join("/")}).`,
    };
  }
  const expName = norm(expected.name).replace(/\b20\d{2}\b/g, "").trim();
  const candName = norm(candidate.name).replace(/\b20\d{2}\b/g, "").trim();
  if (!expName || !candName) {
    return { match: false, reason: "Missing event title for identity check." };
  }
  if (!candName.includes(expName) && !expName.includes(candName)) {
    return {
      match: false,
      reason: `Event title mismatch ("${expected.name}" vs "${candidate.name}").`,
    };
  }
  return { match: true };
}

export const CRITICAL_FIELDS = [
  "name",
  "mode",
  "registration",
  "link",
] as const;

export function deriveEventStatus(
  record: Pick<EventVerificationRecord, "fields" | "conflicts" | "availability" | "legacy">,
): EventVerificationStatus {
  if (record.conflicts.some((c) => c.status === "UNRESOLVED")) {
    return "CONFLICTING";
  }
  const fieldVals = Object.values(record.fields);
  if (fieldVals.length === 0) return "UNVERIFIED";
  if (record.legacy) return "PARTIALLY_VERIFIED";
  if (
    record.availability === "TEMPORARILY_UNAVAILABLE" &&
    fieldVals.some((f) => f.verificationStatus === "VERIFIED")
  ) {
    return "STALE";
  }
  const criticalStatuses = CRITICAL_FIELDS.map(
    (k) => record.fields[k]?.verificationStatus,
  );
  const allCriticalVerified = criticalStatuses.every((s) => s === "VERIFIED");
  const anyVerified = fieldVals.some((f) => f.verificationStatus === "VERIFIED");
  const anyStale = fieldVals.some((f) => f.freshnessStatus === "STALE");
  if (allCriticalVerified && anyStale) return "STALE";
  if (allCriticalVerified) return "VERIFIED";
  if (anyVerified) return "PARTIALLY_VERIFIED";
  return "PENDING_VERIFICATION";
}

// Legacy verified:true records without field-level evidence remain readable
// and NEVER get silently promoted to fully VERIFIED under Phase 02B.2.
export function legacyVerificationRecord(
  event: Hack,
  now: string,
): EventVerificationRecord {
  const fields: Record<string, FieldMeta> = {};
  const keys = [
    "name",
    "mode",
    "registration",
    "link",
    "start",
    "end",
    "deadline",
    "time",
    "submission",
    "submissionTime",
    "eligibility",
    "team",
    "fees",
    "prizes",
    "venue",
    "city",
    "country",
  ] as const;
  for (const k of keys) {
    const val = event[k];
    const hasVal = val !== undefined && val !== null && String(val).trim() !== "";
    fields[k] = {
      value: val,
      verificationStatus: hasVal
        ? event.verified
          ? "UNVERIFIED"
          : "PENDING_REVIEW"
        : "MISSING",
      checkedAt: event.checked || undefined,
      // Legacy starter/unverified records carry no field-level verification evidence yet.
      lastSuccessfulVerificationAt: undefined,
      freshnessStatus: event.refreshed
        ? "FRESH"
        : event.checked
          ? "STALE"
          : "NEVER_CHECKED",
    };
  }
  return {
    eventId: event.id,
    eventStatus: event.verified ? "PARTIALLY_VERIFIED" : "UNVERIFIED",
    availability: "UNKNOWN",
    linkStatus: event.link ? "UNVERIFIED" : "PENDING_REVIEW",
    fields,
    evidence: [],
    conflicts: [],
    legacy: true,
    updatedAt: now,
  };
}

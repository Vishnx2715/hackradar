import type { Hack } from "./data.js";

export type RegistrationLifecycle =
  | "UNKNOWN"
  | "UPCOMING"
  | "OPEN"
  | "CLOSING_SOON"
  | "CLOSED"
  | "REOPENED"
  | "SUSPENDED";

export type SubmissionLifecycle =
  | "UNKNOWN"
  | "NOT_STARTED"
  | "OPEN"
  | "CLOSING_SOON"
  | "CLOSED"
  | "EXTENDED";

export type CompetitionLifecycle =
  | "ANNOUNCED"
  | "UPCOMING"
  | "ONGOING"
  | "POSTPONED"
  | "COMPLETED"
  | "CANCELLED"
  | "UNKNOWN";

export type ChangePriority = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export type EventChangeType =
  | "DEADLINE_EXTENDED"
  | "DEADLINE_SHORTENED"
  | "DEADLINE_ADDED"
  | "DEADLINE_REMOVED"
  | "DEADLINE_CORRECTED"
  | "REGISTRATION_REOPENED"
  | "SUBMISSION_REOPENED"
  | "EVENT_POSTPONED"
  | "EVENT_CANCELLED"
  | "VENUE_CHANGED"
  | "MODE_CHANGED"
  | "FIELD_UPDATED";

export type EventRound = {
  roundId: string;
  eventId: string;
  roundName: string;
  roundType: "ideation" | "prototype" | "presentation" | "finale" | "other";
  mode: "Online" | "Offline" | "Hybrid" | "Unknown";
  startAt?: string;
  endAt?: string;
  submissionDeadline?: string;
  submissionType?: string;
  venue?: string;
  sourceReference?: string;
  verificationStatus: "VERIFIED" | "UNVERIFIED" | "PENDING_REVIEW";
};

export type EventChangeRecord = {
  changeId: string;
  canonicalEventId: string;
  changeType: EventChangeType;
  affectedField: string;
  previousValue: unknown;
  currentValue: unknown;
  detectedAt: string;
  priority: ChangePriority;
  roundId?: string;
};

export function deriveModeFromRounds(
  rounds: EventRound[],
): "Online" | "Offline" | "Hybrid" | "Unknown" {
  const verified = rounds.filter((r) => r.verificationStatus === "VERIFIED");
  const hasOnline = verified.some((r) => r.mode === "Online");
  const hasOffline = verified.some((r) => r.mode === "Offline");
  if (hasOnline && hasOffline) return "Hybrid";
  if (hasOnline) return "Online";
  if (hasOffline) return "Offline";
  return "Unknown";
}

function toIstMs(date: string, time = ""): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const iso = time ? `${date}T${time}:00+05:30` : `${date}T23:59:59+05:30`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function deriveLifecycles(
  e: Pick<
    Hack,
    | "registration"
    | "opens"
    | "deadline"
    | "time"
    | "submission"
    | "submissionTime"
    | "start"
    | "end"
  >,
  nowIst: string,
  overrides: {
    postponed?: boolean;
    cancelled?: boolean;
    suspended?: boolean;
    reopened?: boolean;
    extendedSubmission?: boolean;
  } = {},
): {
  registration: RegistrationLifecycle;
  submission: SubmissionLifecycle;
  competition: CompetitionLifecycle;
} {
  const nowMs = Date.parse(nowIst.length === 16 ? nowIst + ":00+05:30" : nowIst);
  const regClose = toIstMs(e.deadline, e.time);
  const regOpen = e.opens ? Date.parse(`${e.opens}T00:00:00+05:30`) : null;
  const subClose = toIstMs(e.submission, e.submissionTime);
  const startMs = e.start ? Date.parse(`${e.start}T00:00:00+05:30`) : null;
  const endMs = e.end ? Date.parse(`${e.end}T23:59:59+05:30`) : null;

  // Competition lifecycle
  let competition: CompetitionLifecycle = "UNKNOWN";
  if (overrides.cancelled) competition = "CANCELLED";
  else if (overrides.postponed) competition = "POSTPONED";
  else if (endMs && nowMs > endMs) competition = "COMPLETED";
  else if (startMs && endMs && nowMs >= startMs && nowMs <= endMs) competition = "ONGOING";
  else if (startMs && nowMs < startMs) competition = "UPCOMING";

  // Registration lifecycle (never populated from submission-only deadlines!)
  let registration: RegistrationLifecycle = "UNKNOWN";
  if (overrides.suspended || overrides.cancelled) registration = "SUSPENDED";
  else if (overrides.reopened) registration = "REOPENED";
  else if (e.registration === "Closed") registration = "CLOSED";
  else if (regClose && nowMs > regClose) registration = "CLOSED";
  else if (regOpen && nowMs < regOpen) registration = "UPCOMING";
  else if (e.registration === "Upcoming") registration = "UPCOMING";
  else if (e.registration === "Open") {
    if (regClose && regClose - nowMs <= 7 * 86400000) {
      registration = "CLOSING_SOON";
    } else {
      registration = "OPEN";
    }
  }

  // Submission lifecycle (independent from registration)
  let submission: SubmissionLifecycle = "UNKNOWN";
  if (overrides.extendedSubmission) submission = "EXTENDED";
  else if (subClose) {
    if (nowMs > subClose) submission = "CLOSED";
    else if (subClose - nowMs <= 7 * 86400000) submission = "CLOSING_SOON";
    else submission = "OPEN";
  }

  return { registration, submission, competition };
}

export function detectAnnouncement(
  text: string,
): "CANCELLED" | "POSTPONED" | "REOPENED" | "SUSPENDED" | null {
  const t = (text || "").toLowerCase();
  if (!t) return null;
  // Guard against negated statements like "has not been cancelled" or "not postponed".
  if (/\b(?:not|never|no longer)\s+(?:been\s+)?(?:cancell?ed|postponed|suspended)\b/.test(t)) {
    return null;
  }
  if (/\b(?:event|hackathon|competition)\s+(?:has been |is )?cancell?ed\b/.test(t)) {
    return "CANCELLED";
  }
  if (/\b(?:event|hackathon|competition)\s+(?:has been |is )?(?:postponed|rescheduled)\b/.test(t)) {
    return "POSTPONED";
  }
  if (/\bregistrations?\s+(?:have |has )?(?:been )?reopened\b/.test(t)) {
    return "REOPENED";
  }
  if (/\bregistrations?\s+(?:are |is |have been )?suspended\b/.test(t)) {
    return "SUSPENDED";
  }
  return null;
}

export function classifyChangePriority(
  changeType: EventChangeType,
): ChangePriority {
  switch (changeType) {
    case "EVENT_CANCELLED":
    case "DEADLINE_SHORTENED":
      return "CRITICAL";
    case "DEADLINE_EXTENDED":
    case "REGISTRATION_REOPENED":
    case "SUBMISSION_REOPENED":
    case "EVENT_POSTPONED":
    case "VENUE_CHANGED":
    case "MODE_CHANGED":
      return "HIGH";
    case "DEADLINE_ADDED":
    case "DEADLINE_REMOVED":
    case "DEADLINE_CORRECTED":
      return "MEDIUM";
    default:
      return "LOW";
  }
}

export function detectDeadlineChange(params: {
  eventId: string;
  field: "deadline" | "submission";
  prevDate: string;
  prevTime: string;
  nextDate: string;
  nextTime: string;
  detectedAt: string;
}): EventChangeRecord | null {
  const { eventId, field, prevDate, prevTime, nextDate, nextTime, detectedAt } =
    params;
  if (!prevDate && !nextDate) return null;
  if (prevDate === nextDate && prevTime === nextTime) return null;

  const prevMs = toIstMs(prevDate, prevTime);
  const nextMs = toIstMs(nextDate, nextTime);
  let changeType: EventChangeType;
  if (!prevDate && nextDate) changeType = "DEADLINE_ADDED";
  else if (prevDate && !nextDate) changeType = "DEADLINE_REMOVED";
  else if (prevMs !== null && nextMs !== null) {
    if (prevMs === nextMs) return null; // Equivalent timestamps -> no change!
    changeType = nextMs > prevMs ? "DEADLINE_EXTENDED" : "DEADLINE_SHORTENED";
  } else {
    changeType = "DEADLINE_CORRECTED";
  }

  return {
    changeId: `chg-${eventId}-${field}-${nextDate || "none"}`,
    canonicalEventId: eventId,
    changeType,
    affectedField: field,
    previousValue: prevDate ? `${prevDate}${prevTime ? " " + prevTime + " IST" : ""}` : "",
    currentValue: nextDate ? `${nextDate}${nextTime ? " " + nextTime + " IST" : ""}` : "",
    detectedAt,
    priority: classifyChangePriority(changeType),
  };
}

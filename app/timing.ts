// Provider refreshes are shared. IST strings only serve display and older exports.
import type { Report } from "./feed.js";

export const FRESH_MS = 12 * 60 * 60 * 1000;
export const MANUAL_MS = 60 * 1000;
export const BACKOFF_MS = 5 * 60 * 1000;
export const RESTRICTED_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const MAX_RETRY_MS = 6 * 60 * 60 * 1000;
export const LEASE_MS = 60 * 1000;

// Bounded exponential backoff intervals: 5m, 15m, 30m, 60m, 2h, max 6h.
export const RETRY_INTERVALS_MS = [
  5 * 60 * 1000,
  15 * 60 * 1000,
  30 * 60 * 1000,
  60 * 60 * 1000,
  120 * 60 * 1000,
  360 * 60 * 1000,
] as const;

export type RefreshStatus =
  | "NEVER_CHECKED"
  | "IN_PROGRESS"
  | "SUCCESS"
  | "PARTIAL_SUCCESS"
  | "FAILED"
  | "CACHED"
  | "COOLDOWN"
  | "DEFERRED";

export type FailureKind =
  | "temporary"
  | "restricted"
  | "parse"
  | "budget"
  | "unknown";

export type FailureInfo = {
  kind: FailureKind;
  code: string;
  retryAfterMs?: number;
};

export function parseRetryAfterMs(header?: string | null): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0
      ? Math.min(secs * 1000, MAX_RETRY_MS)
      : undefined;
  }
  const ts = Date.parse(trimmed);
  if (Number.isFinite(ts)) {
    const delta = ts - Date.now();
    return delta > 0 ? Math.min(delta, MAX_RETRY_MS) : 0;
  }
  return undefined;
}

export function classifyFailure(reason: unknown): FailureInfo {
  const rawRetry =
    reason &&
    typeof reason === "object" &&
    "retryAfterMs" in reason &&
    typeof (reason as { retryAfterMs?: unknown }).retryAfterMs === "number"
      ? (reason as { retryAfterMs: number }).retryAfterMs
      : undefined;

  if (reason instanceof SyntaxError) {
    return { kind: "parse", code: "Invalid JSON" };
  }
  if (reason instanceof Error) {
    const msg = reason.message || "";
    const http = msg.match(/^HTTP (\d{3})\b/);
    if (http) {
      const status = Number(http[1]);
      if ([401, 403, 404, 410].includes(status)) {
        return { kind: "restricted", code: `HTTP ${status}`, retryAfterMs: rawRetry };
      }
      if ([408, 429, 500, 502, 503, 504].includes(status)) {
        return { kind: "temporary", code: `HTTP ${status}`, retryAfterMs: rawRetry };
      }
      return { kind: "unknown", code: `HTTP ${status}`, retryAfterMs: rawRetry };
    }
    if (/timeout|aborted|abort/i.test(reason.name) || /timeout|timed out/i.test(msg)) {
      return { kind: "temporary", code: "TimeoutError" };
    }
    if (/json|parse|malformed|unexpected|missing required/i.test(msg)) {
      return { kind: "parse", code: "ParseError" };
    }
    if (/budget|deferred/i.test(msg)) {
      return { kind: "budget", code: "BudgetExhausted" };
    }
    return { kind: "temporary", code: reason.name || "Unavailable", retryAfterMs: rawRetry };
  }
  return { kind: "unknown", code: "Unavailable", retryAfterMs: rawRetry };
}

export function computeBackoffMs(
  consecutiveFailures: number,
  kind: FailureKind,
  retryAfterMs?: number,
  jitterFraction = 0,
): number {
  let base: number;
  if (kind === "restricted") {
    base = RESTRICTED_COOLDOWN_MS;
  } else if (kind === "budget") {
    base = BACKOFF_MS;
  } else {
    const idx = Math.max(
      0,
      Math.min(consecutiveFailures - 1, RETRY_INTERVALS_MS.length - 1),
    );
    base = RETRY_INTERVALS_MS[idx];
  }
  if (typeof retryAfterMs === "number" && retryAfterMs > 0) {
    base = Math.max(base, retryAfterMs);
  }
  const capped = Math.min(base, MAX_RETRY_MS);
  if (jitterFraction > 0) {
    const extra = Math.round(capped * Math.min(jitterFraction, 0.2));
    return Math.min(capped + extra, MAX_RETRY_MS);
  }
  return capped;
}

const legacy = (v: string) => (v ? Date.parse(v + ":00+05:30") || 0 : 0);

export function refreshAfter(report: Report, manual = false) {
  const attempted = report.attemptMs ?? legacy(report.attempt);
  if (manual) {
    const baseCooldown = attempted ? attempted + MANUAL_MS : 0;
    const providerRetry =
      typeof report.retryAfterMs === "number" && report.retryAfterMs > 0 && attempted
        ? attempted + report.retryAfterMs
        : 0;
    return Math.max(baseCooldown, providerRetry);
  }
  if (typeof report.nextEligibleAt === "number" && report.nextEligibleAt > 0) {
    return report.nextEligibleAt;
  }
  const success = report.successMs ?? legacy(report.success);
  if (report.status === "PARTIAL_SUCCESS" || report.status === "FAILED" || report.status === "DEFERRED") {
    return attempted ? attempted + BACKOFF_MS : 0;
  }
  return Math.max(
    success ? success + FRESH_MS : 0,
    attempted ? attempted + BACKOFF_MS : 0,
  );
}

export type SyncResult =
  | "cached"
  | "busy"
  | "checked"
  | "cooldown"
  | "conflict"
  | "deferred";

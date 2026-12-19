// Provider refreshes are shared. IST strings only serve display and older exports.
import type { Report } from "./feed.js";
export const FRESH_MS = 12 * 60 * 60 * 1000;
export const MANUAL_MS = 60 * 1000;
const BACKOFF_MS = 5 * 60 * 1000;
const legacy = (v: string) => (v ? Date.parse(v + ":00+05:30") || 0 : 0);

export function refreshAfter(report: Report, manual = false) {
  const attempted = report.attemptMs ?? legacy(report.attempt);
  if (manual) return attempted ? attempted + MANUAL_MS : 0;
  const success = report.successMs ?? legacy(report.success);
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
  | "conflict";

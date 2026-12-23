import { limitedText } from "./body.js";
import { starters } from "./catalog.js";
import { canonical, duplicate, type Hack, status } from "./data.js";
import {
  addEvidence,
  classifyLinkState,
  createEvidence,
  deriveEventStatus,
  legacyVerificationRecord,
  validateEventIdentity,
  validateSchedule,
  type EventVerificationRecord,
  type SourceAuthority,
} from "./verification.js";
import {
  appendHistory,
  reconcileField,
  type VerificationHistoryEntry,
} from "./conflicts.js";
import {
  findDuplicateCandidates,
  type DuplicateReviewItem,
  type MergeRecord,
} from "./deduplication.js";
import {
  detectDeadlineChange,
  type EventChangeRecord,
} from "./lifecycle.js";
import {
  classifyFailure,
  computeBackoffMs,
  FRESH_MS,
  parseRetryAfterMs,
  type FailureKind,
  type RefreshStatus,
} from "./timing.js";
import {
  registrationRules,
  candidate,
  devfolio,
  devpost,
  organizer,
  safePost,
  accept,
  plain,
  type Listing,
} from "./providers.js";

export type SourceState = {
  sourceId: string;
  operationType: "discovery" | "verify";
  lastAttemptAt: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
  nextEligibleAt?: number;
  consecutiveFailures: number;
  lastFailureReason?: string;
  lastFailureKind?: FailureKind;
  attemptedCount: number;
  successfulCount: number;
  failedCount: number;
  deferredCount: number;
  newEventCount: number;
  durationMs: number;
};

export type CollectOptions = {
  budgetMs?: number;
  maxConcurrency?: number;
  nowMs?: number;
};

export type Report = {
  attempt: string;
  attemptMs?: number;
  successMs?: number;
  success: string;
  status?: RefreshStatus;
  lastSuccessfulDiscoveryAt?: string;
  lastSuccessfulDiscoveryMs?: number;
  lastSuccessfulVerificationAt?: string;
  lastSuccessfulVerificationMs?: number;
  nextEligibleAt?: number;
  retryAfterMs?: number;
  page: number;
  verified: number;
  added: number;
  unavailable: number;
  deferred?: number;
  durationMs?: number;
  failures?: Record<string, number>;
  review: number;
  scanned: number;
  discovery: boolean;
  sources?: Record<string, SourceState>;
  log: { name: string; detail: string; at: string }[];
  alerts: string[];
};
export type Cache = {
  report: Report;
  events: Hack[];
  hashes: Record<string, string>;
  offset: number;
  pending?: Hack[];
  verification?: Record<string, EventVerificationRecord>;
  history?: VerificationHistoryEntry[];
  aliases?: Record<string, string>;
  merges?: MergeRecord[];
  duplicateQueue?: DuplicateReviewItem[];
  blockedPairs?: string[];
  changes?: EventChangeRecord[];
};
export const emptyCache: Cache = {
  report: {
    attempt: "",
    success: "",
    page: 0,
    verified: 0,
    added: 0,
    unavailable: 0,
    review: 0,
    scanned: 0,
    discovery: false,
    log: [],
    alerts: [],
  },
  events: [],
  hashes: {},
  offset: 0,
};
const endpoint = "https://devpost.com/api/hackathons";
async function read(url: string) {
  const r = await fetch(url, {
    headers: {
      Accept: url.startsWith(endpoint) ? "application/json" : "text/html",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(5100),
  });
  if (!r.ok || Number(r.headers.get("content-length")) > 2200000) {
    const err = new Error("HTTP " + r.status) as Error & {
      retryAfterMs?: number;
    };
    const retryAfter = parseRetryAfterMs(r.headers.get("retry-after"));
    if (retryAfter !== undefined) err.retryAfterMs = retryAfter;
    throw err;
  }
  const body = await limitedText(r.body, 2200000);
  if (!body || body.length > 2200000) throw Error("Source unavailable");
  return body;
}
const tracked = [
  "start",
  "end",
  "deadline",
  "time",
  "submission",
  "submissionTime",
  "opens",
  "registration",
  "prizes",
  "team",
  "venue",
  "mode",
  "name",
  "eligibility",
  "fees",
] as const;
export async function collect(
  previous: Cache,
  now: string,
  request = read,
  options: CollectOptions = {},
): Promise<Cache> {
  const prev = previous.report;
  const nowMs = options.nowMs ?? Date.now();
  const budgetMs = options.budgetMs ?? 20000;
  const maxConcurrency = Math.max(1, Math.min(options.maxConcurrency ?? 5, 10));
  const nextPage = prev.page < 2 || prev.page >= 60 ? 2 : prev.page + 1;
  const prevSources = prev.sources || {};
  const sources: Record<string, SourceState> = {};

  function getSource(
    sourceId: string,
    operationType: "discovery" | "verify",
  ): SourceState {
    if (!sources[sourceId]) {
      const old = prevSources[sourceId];
      sources[sourceId] = {
        sourceId,
        operationType,
        lastAttemptAt: now,
        lastSuccessAt: old?.lastSuccessAt,
        lastFailureAt: old?.lastFailureAt,
        nextEligibleAt: old?.nextEligibleAt,
        consecutiveFailures: old?.consecutiveFailures || 0,
        lastFailureReason: old?.lastFailureReason,
        lastFailureKind: old?.lastFailureKind,
        attemptedCount: 0,
        successfulCount: 0,
        failedCount: 0,
        deferredCount: 0,
        newEventCount: 0,
        durationMs: 0,
      };
    }
    return sources[sourceId];
  }

  let maxRetryAfterMs = 0;
  const report: Report = {
    ...emptyCache.report,
    log: [...prev.log],
    alerts: [...prev.alerts],
    attempt: now,
    attemptMs: nowMs,
    failures: {},
    deferred: 0,
    success: prev.success,
    successMs: prev.successMs,
    lastSuccessfulDiscoveryAt: prev.lastSuccessfulDiscoveryAt,
    lastSuccessfulDiscoveryMs: prev.lastSuccessfulDiscoveryMs,
    lastSuccessfulVerificationAt: prev.lastSuccessfulVerificationAt,
    lastSuccessfulVerificationMs: prev.lastSuccessfulVerificationMs,
    page: prev.page || 1,
    sources,
  };
  const hashes = { ...previous.hashes };
  const verification: Record<string, EventVerificationRecord> = {
    ...(previous.verification || {}),
  };
  let nextHistory: VerificationHistoryEntry[] = [...(previous.history || [])];
  const nextChanges: EventChangeRecord[] = [...(previous.changes || [])];
  const aliases: Record<string, string> = { ...(previous.aliases || {}) };
  const merges: MergeRecord[] = [...(previous.merges || [])];
  const blockedPairs: string[] = [...(previous.blockedPairs || [])];
  const blockedSet = new Set(blockedPairs);
  const duplicateQueue: DuplicateReviewItem[] = [
    ...(previous.duplicateQueue || []),
  ];
  const verifiedFieldsList = [
    "name",
    "mode",
    "registration",
    "link",
    "start",
    "end",
    "opens",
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
  const events = new Map(
    previous.events
      .filter(
        (e) =>
          !e.submission ||
          Date.parse(now.slice(0, 10)) - Date.parse(e.submission) <
            45 * 86400000,
      )
      .map((e) => [canonical(e.link), e]),
  );
  const known = starters.map((e) => events.get(canonical(e.link)) || e);
  const queue: Hack[] = [];
  const log = (name: string, detail: string) =>
    report.log.unshift({ name, detail, at: now });
  function failed(reason: unknown, source?: SourceState) {
    report.unavailable++;
    const info = classifyFailure(reason);
    report.failures![info.code] = (report.failures![info.code] || 0) + 1;
    if (typeof info.retryAfterMs === "number" && info.retryAfterMs > 0) {
      maxRetryAfterMs = Math.max(maxRetryAfterMs, info.retryAfterMs);
    }
    if (source) {
      source.failedCount++;
      source.lastFailureAt = now;
      source.lastFailureReason = info.code;
      source.lastFailureKind = info.kind;
    }
  }
  const discSource = getSource("devpost:discovery", "discovery");
  const prevDisc = prevSources["devpost:discovery"];
  const discFresh =
    Boolean(prevDisc?.nextEligibleAt) &&
    prevDisc!.consecutiveFailures === 0 &&
    nowMs < prevDisc!.nextEligibleAt!;
  let page1Ok = discFresh;
  let page2Ok = discFresh;
  if (discFresh) {
    // Healthy fresh discovery source: skip refetching and preserve timestamps.
    report.discovery = Boolean(prev.discovery);
    report.lastSuccessfulDiscoveryAt = prev.lastSuccessfulDiscoveryAt;
    report.lastSuccessfulDiscoveryMs = prev.lastSuccessfulDiscoveryMs;
    discSource.lastSuccessAt = prevDisc?.lastSuccessAt;
    discSource.nextEligibleAt = prevDisc?.nextEligibleAt;
    discSource.consecutiveFailures = 0;
  } else {
    const discStarted = Date.now();
    const jobs = [1, nextPage];
    discSource.attemptedCount = jobs.length;
    const results = await Promise.allSettled(
      jobs.map(async (page) => {
        const response = JSON.parse(
          await request(endpoint + (page === 1 ? "" : "?page=" + page)),
        );
        if (!Array.isArray(response?.hackathons)) {
          throw new SyntaxError("Invalid discovery JSON format");
        }
        return response.hackathons.slice(0, 12) as Listing[];
      }),
    );
    discSource.durationMs = Date.now() - discStarted;
    // Valid response (even zero results!) counts as a successful discovery call.
    page1Ok = results[0].status === "fulfilled";
    page2Ok = results[1].status === "fulfilled";
    report.discovery = page1Ok;
    if (page1Ok) {
      report.lastSuccessfulDiscoveryAt = now;
      report.lastSuccessfulDiscoveryMs = nowMs;
    }
    for (const [k, res] of results.entries()) {
      if (res.status === "rejected") {
        failed(res.reason, discSource);
        continue;
      }
      discSource.successfulCount++;
      if (k === 1) {
        // Only advance pagination when page 2 actually succeeded.
        report.page = res.value.length === 0 ? 1 : nextPage;
      }
      for (const row of res.value) {
        const e = candidate(row);
        if (!e || Date.parse(now.slice(0, 10)) - Date.parse(e.end) > 86400000)
          continue;
        if (
          events.has(canonical(e.link)) ||
          known.some((v) => v.link === e.link) ||
          duplicate([...queue, ...known], e) ||
          queue.some((v) => v.link === e.link)
        )
          continue;
        queue.push(e);
      }
    }
    // If page 2 failed, keep previous page so it is retried next time.
    if (!page2Ok && prev.page >= 2) report.page = prev.page;
    if (discSource.failedCount === 0) {
      discSource.consecutiveFailures = 0;
      discSource.lastSuccessAt = now;
      discSource.nextEligibleAt = nowMs + FRESH_MS;
    } else {
      discSource.consecutiveFailures =
        (prevDisc?.consecutiveFailures || 0) + 1;
      discSource.nextEligibleAt =
        nowMs +
        computeBackoffMs(
          discSource.consecutiveFailures,
          discSource.lastFailureKind || "temporary",
          maxRetryAfterMs || undefined,
        );
    }
  }
  const fixed = known.filter(
    (e) =>
      !e.end || Date.parse(now.slice(0, 10)) - Date.parse(e.end) < 2 * 86400000,
  );
  const dynamic = [...events.values()]
    .filter(
      (e) =>
        !starters.some((s) => s.link === e.link) && status(e, now) !== "Closed",
    )
    .sort((a, b) => (a.refreshed || "").localeCompare(b.refreshed || ""));
  const rotated = (arr: Hack[], n: number) =>
    arr.length
      ? Array.from(
          { length: Math.min(n, arr.length) },
          (_, i) => arr[(previous.offset + i) % arr.length],
        )
      : [];
  const plan = [...queue.slice(0, 14), ...dynamic.slice(0, 8)];
  const follow = rotated(fixed, 37 - plan.length);
  plan.push(...follow);
  const verified: Hack[] = [];
  const started = Date.now();
  async function next() {
    for (let job = plan.shift(); job; job = plan.shift()) {
      const e = job,
        key = canonical(e.link),
        fresh = !e.verified;
      // URLs come only from the fixed catalog or a validated single Devpost subdomain.
      const dp = safePost(e.link),
        df = /^https:\/\/[a-z\d-]+\.devfolio\.co\/overview$/.test(e.link);
      if (!dp && !starters.some((s) => s.link === e.link)) continue;
      const srcId = dp
        ? "devpost:verify"
        : df
          ? "devfolio:verify"
          : "organizer:verify";
      const src = getSource(srcId, "verify");
      const prevSrc = prevSources[srcId];
      // Enforce per-source verification cooldown BEFORE making any network request.
      if (
        prevSrc?.nextEligibleAt &&
        nowMs < prevSrc.nextEligibleAt
      ) {
        report.deferred = (report.deferred || 0) + 1;
        src.deferredCount++;
        src.nextEligibleAt = prevSrc.nextEligibleAt;
        src.consecutiveFailures = prevSrc.consecutiveFailures;
        src.lastFailureAt = prevSrc.lastFailureAt;
        src.lastFailureReason = prevSrc.lastFailureReason;
        src.lastFailureKind = prevSrc.lastFailureKind;
        continue;
      }
      if (Date.now() - started > budgetMs) {
        report.deferred = (report.deferred || 0) + 1;
        src.deferredCount++;
        continue;
      }
      const url = df ? e.link.replace(/overview$/, "schedule") : e.link;
      report.scanned++;
      src.attemptedCount++;
      const itemStart = Date.now();
      try {
        const html = await request(url);
        let item = dp
          ? devpost(e, html, fresh)
          : df
            ? devfolio(e, html, now)
            : organizer(e, html, now);
        if (
          dp &&
          item &&
          item.registration !== "Closed" &&
          starters.some((s) => s.link === e.link && s.deadline)
        ) {
          try {
            const rules = registrationRules(
              item,
              await request(e.link + "rules"),
            );
            if (rules) item = rules;
            else if (
              item.submission !== e.submission ||
              item.submissionTime !== e.submissionTime
            ) {
              item = { ...item, deadline: "", time: "" };
              report.review++;
            }
          } catch (reason) {
            failed(reason, src);
          }
        }
        if (!dp && !df && !item) {
          const lines = plain(html)
            .match(
              /.{0,24}(?:registrations?|applications?|deadlines?|eligibility|team size|prizes?).{0,85}/gi,
            )
            ?.slice(0, 30)
            .join(" ");
          if (!lines) {
            failed(new Error("Incomplete HTML"), src);
            continue;
          }
          const hash = lines
            .split("")
            .reduce(
              (n, x) => Math.imul(n ^ x.charCodeAt(0), 16777619) >>> 0,
              2166136261,
            )
            .toString(16);
          if (
            hashes[key] &&
            hashes[key] !== hash &&
            !report.alerts.includes(key)
          ) {
            report.alerts.push(key);
            log(e.name, "Organizer text changed · review the official page");
          }
          hashes[key] = hash;
          report.review++;
          src.successfulCount++;
          continue;
        }
        if (!item || !accept(item, now, fresh)) {
          report.review++;
          src.successfulCount++;
          continue;
        }
        // Validate schedule consistency & edition identity before accepting extracted updates.
        const sched = validateSchedule({
          start: item.start,
          end: item.end,
          deadline: item.deadline,
          submission: item.submission,
        });
        const ident = fresh
          ? { match: true }
          : validateEventIdentity(
              { name: e.name, start: e.start, end: e.end, link: e.link },
              { name: item.name, start: item.start, end: item.end },
            );
        if (!sched.valid || !ident.match) {
          report.review++;
          src.successfulCount++;
          continue;
        }
        // Record field-level evidence & reconcile against existing verification metadata.
        const authority: SourceAuthority =
          dp || df ? "AUTHORIZED_REGISTRATION_PLATFORM" : "OFFICIAL_ORGANIZER";
        const method = dp ? "devpost-html" : df ? "devfolio-schedule" : "organizer-html";
        // Record evidence ONLY for fields actually extracted from this response
        // (e.g. a Devfolio /schedule response must NOT refresh inherited prizes/team/fees).
        const extractedFields: ReadonlyArray<(typeof verifiedFieldsList)[number]> =
          df
            ? ["opens", "deadline", "time", "start", "end", "registration"]
            : verifiedFieldsList;
        const normalizedValues: Record<string, unknown> = {};
        const observedFields: string[] = [];
        for (const fk of extractedFields) {
          const val = item[fk];
          if (val !== undefined && val !== null && String(val).trim() !== "") {
            normalizedValues[fk] = val;
            observedFields.push(fk);
          }
        }
        const evRecord: EventVerificationRecord = verification[item.id]
          ? {
              ...verification[item.id],
              fields: { ...verification[item.id].fields },
              evidence: [...verification[item.id].evidence],
              conflicts: [...verification[item.id].conflicts],
            }
          : { ...legacyVerificationRecord(e, now), legacy: false };
        const evidence = createEvidence({
          sourceId: srcId,
          sourceUrl: url,
          sourceAuthority: authority,
          observedAt: now,
          verifiedAt: now,
          method,
          fields: observedFields,
          normalizedValues,
        });
        evRecord.evidence = addEvidence(evRecord.evidence, evidence);
        const mergedItem: Hack = { ...item };
        for (const fk of extractedFields) {
          const rec = reconcileField({
            eventId: item.id,
            field: fk,
            existing: evRecord.fields[fk],
            candidateValue: item[fk],
            sourceUrl: url,
            sourceAuthority: authority,
            observedAt: now,
            method,
            evidenceRef: evidence.id,
          });
          evRecord.fields[fk] = rec.nextField;
          if (rec.conflict) {
            evRecord.conflicts = [
              rec.conflict,
              ...evRecord.conflicts.filter((c) => c.field !== fk),
            ].slice(0, 12);
          }
          // Preserve previously verified / reviewer-corrected value when weaker/conflicting.
          if (!rec.accepted && rec.nextField.value !== undefined && String(rec.nextField.value).trim() !== "") {
            (mergedItem as Record<string, unknown>)[fk] = rec.nextField.value;
          }
          if (rec.historyEntry) {
            nextHistory = appendHistory(nextHistory, rec.historyEntry);
          }
        }
        evRecord.availability = "AVAILABLE";
        evRecord.linkStatus = classifyLinkState(url, 200, html);
        evRecord.legacy = false;
        evRecord.eventStatus = deriveEventStatus(evRecord);
        evRecord.updatedAt = now;
        verification[mergedItem.id] = evRecord;

        verified.push({
          ...mergedItem,
          refreshed: now,
          checked: fresh ? now.slice(0, 10) : e.checked,
        });
        src.successfulCount++;
        report.alerts = report.alerts.filter((x) => x !== key);
      } catch (reason) {
        const prevRec = verification[e.id];
        if (prevRec) {
          const httpMatch =
            reason instanceof Error ? reason.message.match(/^HTTP (\d{3})\b/) : null;
          const code = httpMatch ? Number(httpMatch[1]) : undefined;
          verification[e.id] = {
            ...prevRec,
            availability:
              code === 401 || code === 403
                ? "RESTRICTED"
                : "TEMPORARILY_UNAVAILABLE",
            linkStatus: classifyLinkState(url, code),
            updatedAt: now,
          };
        }
        failed(reason, src);
      } finally {
        src.durationMs += Date.now() - itemStart;
      }
    }
  }
  await Promise.all(Array.from({ length: maxConcurrency }, () => next()));
  for (const e of verified) {
    const key = canonical(e.link),
      old = events.get(key) || known.find((x) => canonical(x.link) === key);
    if (!old) {
      if (
        events.size >= 650 ||
        duplicate([...known, ...events.values()], e) ||
        [...events.values()].some((v) => v.id === e.id)
      )
        continue;
      report.added++;
      discSource.newEventCount++;
      log(e.name, "New verified listing");
    } else {
      const changes = tracked
        .filter((k) => old[k] !== e[k])
        .map((k) => k + " · " + (old[k] || "—") + " → " + (e[k] || "—"));
      if (changes.length) log(e.name, changes.join(", ").slice(0, 320));
      const regChg = detectDeadlineChange({
        eventId: e.id,
        field: "deadline",
        prevDate: old.deadline,
        prevTime: old.time,
        nextDate: e.deadline,
        nextTime: e.time,
        detectedAt: now,
      });
      if (regChg && !nextChanges.some((c) => c.changeId === regChg.changeId)) {
        nextChanges.unshift(regChg);
      }
      const subChg = detectDeadlineChange({
        eventId: e.id,
        field: "submission",
        prevDate: old.submission,
        prevTime: old.submissionTime,
        nextDate: e.submission,
        nextTime: e.submissionTime,
        detectedAt: now,
      });
      if (subChg && !nextChanges.some((c) => c.changeId === subChg.changeId)) {
        nextChanges.unshift(subChg);
      }
    }
    events.set(key, e);
    report.verified++;
  }
  // Multi-signal duplicate candidate scan across active catalog events.
  const allActive = [...events.values()];
  const candScan = findDuplicateCandidates(allActive, { blockedPairs: blockedSet });
  for (const m of candScan.matches) {
    const pairKey = [m.a, m.b].sort().join("::");
    if (
      duplicateQueue.some(
        (q) =>
          [q.candidateEventId, q.matchedEventId].sort().join("::") === pairKey,
      )
    ) {
      continue;
    }
    duplicateQueue.unshift({
      id: `dup-${pairKey}`,
      candidateEventId: m.a,
      matchedEventId: m.b,
      score: m.evaluation.score,
      decision: m.evaluation.decision,
      matchingSignals: m.evaluation.matchingSignals,
      conflictingSignals: m.evaluation.conflictingSignals,
      status: "PENDING",
      detectedAt: now,
    });
  }
  // Finalize per-source retry eligibility & failure counters.
  for (const src of Object.values(sources)) {
    if (src.sourceId === "devpost:discovery") continue;
    const prevSrc = prevSources[src.sourceId];
    if (src.attemptedCount === 0 && src.deferredCount > 0 && prevSrc?.nextEligibleAt && nowMs < prevSrc.nextEligibleAt) {
      // Source stayed on cooldown (no requests sent) — preserve its cooldown unchanged.
      src.nextEligibleAt = prevSrc.nextEligibleAt;
      src.consecutiveFailures = prevSrc.consecutiveFailures;
      continue;
    }
    if (src.failedCount === 0 && src.deferredCount === 0) {
      if (src.successfulCount > 0) {
        src.consecutiveFailures = 0;
        src.lastSuccessAt = now;
        src.nextEligibleAt = nowMs + FRESH_MS;
      }
    } else if (src.failedCount > 0) {
      src.consecutiveFailures =
        (prevSources[src.sourceId]?.consecutiveFailures || 0) + 1;
      src.nextEligibleAt =
        nowMs +
        computeBackoffMs(
          src.consecutiveFailures,
          src.lastFailureKind || "temporary",
          maxRetryAfterMs || undefined,
        );
    } else if (src.deferredCount > 0) {
      src.nextEligibleAt = nowMs + computeBackoffMs(1, "budget");
    }
  }
  if (report.verified > 0) {
    report.lastSuccessfulVerificationAt = now;
    report.lastSuccessfulVerificationMs = nowMs;
  }
  // Classify refresh outcome accurately — NEVER mark partial failure as global SUCCESS.
  const hasFailures = report.unavailable > 0;
  const hasDeferred = (report.deferred || 0) > 0;
  const anySucceeded = page1Ok || page2Ok || report.verified > 0;
  let refreshStatus: RefreshStatus;
  if (!hasFailures && !hasDeferred && anySucceeded) {
    refreshStatus = "SUCCESS";
  } else if (anySucceeded && (hasFailures || hasDeferred)) {
    refreshStatus = "PARTIAL_SUCCESS";
  } else if (hasDeferred && !hasFailures) {
    refreshStatus = "DEFERRED";
  } else {
    refreshStatus = "FAILED";
  }
  report.status = refreshStatus;
  if (maxRetryAfterMs > 0) report.retryAfterMs = maxRetryAfterMs;
  report.durationMs = Date.now() - started;
  if (refreshStatus === "SUCCESS") {
    report.success = now;
    report.successMs = nowMs;
  }
  const retryTimes = Object.values(sources)
    .filter((s) => s.consecutiveFailures > 0 && s.nextEligibleAt)
    .map((s) => s.nextEligibleAt!);
  report.nextEligibleAt =
    refreshStatus === "SUCCESS"
      ? nowMs + FRESH_MS
      : retryTimes.length > 0
        ? Math.min(...retryTimes)
        : nowMs + computeBackoffMs(1, hasDeferred ? "budget" : "temporary");
  report.log = report.log.slice(0, 40);
  return {
    report,
    events: [...events.values()],
    hashes,
    offset: previous.offset + follow.length,
    verification,
    history: nextHistory,
    aliases,
    merges: merges.slice(0, 100),
    duplicateQueue: duplicateQueue.slice(0, 100),
    blockedPairs: blockedPairs.slice(0, 200),
    changes: nextChanges.slice(0, 100),
    pending: [
      ...new Map(
        [...queue, ...(previous.pending || [])]
          .filter(
            (e) => !events.has(canonical(e.link)) && e.end >= now.slice(0, 10),
          )
          .map((e) => [e.link, e]),
      ).values(),
    ].slice(0, 45),
  };
}

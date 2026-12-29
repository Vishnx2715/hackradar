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
import {
  discoverBraveSearch,
  discoverDevfolio,
  discoverEventNews,
  discoverHackerEarth,
  discoverHack2skill,
  discoverHackIndia,
  discoverHackQuest,
  discoverKnowAFest,
  discoverMLH,
  discoverReskilll,
  discoverTechsnap,
  discoverUnstop,
  type DiscoveredEvent,
  type DiscoveryProviderId,
  type DiscoveryRequestFn,
  type ProviderBatchResult,
  type ProviderCursor,
  type SubmittedOpportunity,
} from "./discovery.js";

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

export const MAX_CATALOG_EVENTS = 2500;

export type CollectOptions = {
  budgetMs?: number;
  maxConcurrency?: number;
  nowMs?: number;
  enableMultiProvider?: boolean;
  providers?: DiscoveryProviderId[];
  mutedUrls?: string[];
  protectedEventIds?: string[];
  braveApiKey?: string;
  multiRequest?: DiscoveryRequestFn;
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
  cursors?: Record<string, ProviderCursor>;
  submissions?: SubmittedOpportunity[];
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
async function read(
  url: string,
  init?: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string },
) {
  const isJson =
    url.startsWith(endpoint) ||
    init?.headers?.Accept === "application/json" ||
    url.includes("unstop.com/api/") ||
    url.includes("api.devfolio.co") ||
    url.includes("hackerearth.com/chrome-extension/");
  const r = await fetch(url, {
    method: init?.method || "GET",
    headers: {
      Accept: isJson ? "application/json" : "text/html",
      ...(init?.headers || {}),
    },
    ...(init?.body ? { body: init.body } : {}),
    redirect: "manual",
    signal: AbortSignal.timeout(5500),
  });
  if (!r.ok || Number(r.headers.get("content-length")) > 2500000) {
    const err = new Error("HTTP " + r.status) as Error & {
      retryAfterMs?: number;
    };
    const retryAfter = parseRetryAfterMs(r.headers.get("retry-after"));
    if (retryAfter !== undefined) err.retryAfterMs = retryAfter;
    throw err;
  }
  const body = await limitedText(r.body, 2500000);
  if (!body || body.length > 2500000) throw Error("Source unavailable");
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
  const mutedSet = new Set((options.mutedUrls || []).map((u) => canonical(u)));
  const protectedSet = new Set(options.protectedEventIds || []);
  const cursors: Record<string, ProviderCursor> = { ...(previous.cursors || {}) };
  const duplicateQueue: DuplicateReviewItem[] = [
    ...(previous.duplicateQueue || []),
  ];
  const runMultiProvider =
    options.enableMultiProvider === true ||
    Array.isArray(options.providers) ||
    request === read;
  const activeProviders = new Set<DiscoveryProviderId>(
    options.providers || [
      "unstop",
      "devfolio",
      "hackerearth",
      "knowafest",
      "mlh",
      "hackindia",
      "techsnap",
      "eventnews",
      "hack2skill",
      "reskilll",
      "hackquest",
      ...(options.braveApiKey || process.env.BRAVE_SEARCH_API_KEY
        ? (["brave_search"] as DiscoveryProviderId[])
        : []),
    ],
  );
  const multiReq: DiscoveryRequestFn =
    options.multiRequest || ((u, init) => (request === read ? read(u, init) : request(u)));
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
  // Run multi-provider discovery adapters (Unstop, Devfolio, HackerEarth, aggregators, optional Brave Search).
  const multiPending: Hack[] = [];
  if (runMultiProvider && Date.now() - started < budgetMs) {
    const adapterTasks = (
      [
        { id: "unstop", run: () => discoverUnstop(multiReq, now, cursors.unstop) },
        { id: "devfolio", run: () => discoverDevfolio(multiReq, now, cursors.devfolio) },
        { id: "hackerearth", run: () => discoverHackerEarth(multiReq, now) },
        { id: "knowafest", run: () => discoverKnowAFest(multiReq, now) },
        { id: "mlh", run: () => discoverMLH(multiReq, now) },
        { id: "hackindia", run: () => discoverHackIndia(multiReq, now) },
        { id: "techsnap", run: () => discoverTechsnap(multiReq, now) },
        { id: "eventnews", run: () => discoverEventNews(multiReq, now) },
        { id: "hack2skill", run: () => discoverHack2skill(multiReq, now) },
        { id: "reskilll", run: () => discoverReskilll(multiReq, now) },
        { id: "hackquest", run: () => discoverHackQuest(multiReq, now) },
        {
          id: "brave_search",
          run: () =>
            discoverBraveSearch(
              options.braveApiKey ?? process.env.BRAVE_SEARCH_API_KEY,
              multiReq,
              now,
              "tn",
            ),
        },
      ] satisfies Array<{ id: DiscoveryProviderId; run: () => Promise<ProviderBatchResult> }>
    ).filter((t) => activeProviders.has(t.id));

    const eligibleTasks = adapterTasks.filter((t) => {
      const srcId = `${t.id}:discovery`;
      const prevSrc = prevSources[srcId];
      if (prevSrc?.nextEligibleAt && nowMs < prevSrc.nextEligibleAt) {
        const s = getSource(srcId, "discovery");
        s.deferredCount++;
        s.lastSuccessAt = prevSrc.lastSuccessAt;
        s.nextEligibleAt = prevSrc.nextEligibleAt;
        s.consecutiveFailures = prevSrc.consecutiveFailures;
        return false;
      }
      return true;
    });

    const settled = await Promise.allSettled(
      eligibleTasks.map(async (task) => {
        const t0 = Date.now();
        const res = await task.run();
        return { taskId: task.id, res, ms: Date.now() - t0 };
      }),
    );

    const ingestDiscovered = (ev: DiscoveredEvent, src: SourceState) => {
      const key = canonical(ev.hack.link);
      if (mutedSet.has(key)) return;
      if (ev.trustLevel === "pending_review") {
        if (!events.has(key) && !known.some((k) => canonical(k.link) === key)) {
          multiPending.push(ev.hack);
        }
        return;
      }
      const existing = events.get(key) || known.find((x) => canonical(x.link) === key);
      if (existing) {
        // Update official fields on existing listing without losing user/personal state or edition identity.
        const updated: Hack = {
          ...existing,
          deadline: ev.hack.deadline || existing.deadline,
          time: ev.hack.time || existing.time,
          opens: ev.hack.opens || existing.opens,
          start: ev.hack.start || existing.start,
          end: ev.hack.end || existing.end,
          registration: ev.hack.registration !== "Unknown" ? ev.hack.registration : existing.registration,
          prizes: ev.hack.prizes || existing.prizes,
          team: ev.hack.team || existing.team,
          organizer: ev.hack.organizer || existing.organizer,
          providerId: existing.providerId || ev.hack.providerId,
          sourceListingId: existing.sourceListingId || ev.hack.sourceListingId,
          edition: existing.edition || ev.hack.edition,
          officialUrl: existing.officialUrl || ev.hack.officialUrl,
          lastVerifiedAt: now,
          refreshed: now,
        };
        const regChg = detectDeadlineChange({
          eventId: existing.id,
          field: "deadline",
          prevDate: existing.deadline,
          prevTime: existing.time,
          nextDate: updated.deadline,
          nextTime: updated.time,
          detectedAt: now,
        });
        if (regChg && !nextChanges.some((c) => c.changeId === regChg.changeId)) {
          nextChanges.unshift(regChg);
        }
        events.set(key, updated);
        return;
      }
      // Cross-provider duplicate guard before auto-inserting into shared events.
      if (duplicate([...known, ...events.values()], ev.hack)) {
        return;
      }
      events.set(key, ev.hack);
      report.added++;
      src.newEventCount++;
      log(ev.hack.name, `Discovered via ${ev.providerId}`);
    };

    for (const s of settled) {
      if (s.status !== "fulfilled") continue;
      const { taskId, res, ms } = s.value;
      const src = getSource(`${taskId}:discovery`, "discovery");
      src.attemptedCount += Math.max(1, res.fetchedCount > 0 ? 1 : 1);
      src.durationMs = ms;
      cursors[taskId] = res.nextCursor;
      if (res.error && res.events.length === 0) {
        failed(new Error(res.error), src);
        src.consecutiveFailures = (prevSources[src.sourceId]?.consecutiveFailures || 0) + 1;
        src.nextEligibleAt =
          nowMs +
          computeBackoffMs(
            src.consecutiveFailures,
            src.lastFailureKind || "temporary",
            maxRetryAfterMs || undefined,
          );
      } else {
        src.successfulCount++;
        src.consecutiveFailures = 0;
        src.lastSuccessAt = now;
        src.nextEligibleAt = nowMs + FRESH_MS;
        if (res.error) {
          failed(new Error(res.error), src);
        }
        for (const ev of res.events) {
          ingestDiscovered(ev, src);
        }
      }
    }
  }
  for (const e of verified) {
    const key = canonical(e.link),
      old = events.get(key) || known.find((x) => canonical(x.link) === key);
    if (!old) {
      if (
        events.size >= MAX_CATALOG_EVENTS ||
        mutedSet.has(key) ||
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
  // Safe retention when over MAX_CATALOG_EVENTS: prune oldest closed/expired unprotected events only.
  if (events.size > MAX_CATALOG_EVENTS) {
    const removable = [...events.entries()]
      .filter(([, ev]) => !protectedSet.has(ev.id) && status(ev, now) === "Closed")
      .sort((a, b) => (a[1].end || "").localeCompare(b[1].end || ""));
    for (const [k] of removable) {
      if (events.size <= MAX_CATALOG_EVENTS) break;
      events.delete(k);
    }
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
    if (src.operationType === "discovery") continue;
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
  const anySucceeded =
    page1Ok ||
    page2Ok ||
    report.verified > 0 ||
    report.added > 0 ||
    Object.values(sources).some((s) => s.operationType === "discovery" && s.successfulCount > 0);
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
    cursors,
    submissions: previous.submissions || [],
    pending: [
      ...new Map(
        [...queue, ...multiPending, ...(previous.pending || [])]
          .filter(
            (e) =>
              !events.has(canonical(e.link)) &&
              (!e.end || e.end >= now.slice(0, 10)),
          )
          .map((e) => [e.link, e]),
      ).values(),
    ].slice(0, 120),
  };
}

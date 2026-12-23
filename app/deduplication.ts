import type { Hack } from "./data.js";

export const MERGE_ALGO_VERSION = "2b3.1";

export const MATCH_WEIGHTS = {
  name: 25,
  organizer: 20,
  source: 20,
  dates: 15,
  edition: 10,
  location: 5,
  other: 5,
} as const;

export const MATCH_THRESHOLDS = {
  highConfidence: 95,
  possibleDuplicate: 75,
} as const;

export type MatchDecision =
  | "EXACT_MATCH"
  | "HIGH_CONFIDENCE_MATCH"
  | "POSSIBLE_DUPLICATE"
  | "DISTINCT_EVENT"
  | "INSUFFICIENT_EVIDENCE";

export type EventLike = Partial<Hack> & {
  id: string;
  name: string;
  organizer?: string;
  edition?: string;
  eventYear?: string;
  providerId?: string;
  sourceListingId?: string;
};

export type MatchEvaluation = {
  score: number;
  decision: MatchDecision;
  matchingSignals: string[];
  conflictingSignals: string[];
  hardConflict: boolean;
  automaticMergeAllowed: boolean;
};

export type MergeRecord = {
  mergeId: string;
  canonicalEventId: string;
  mergedEventIds: string[];
  sourceUrls: string[];
  mergedAt: string;
  method: "automatic" | "manual";
  score: number;
  reasons: string[];
  reviewer?: string;
  algorithmVersion: string;
  reversed?: boolean;
  reversedAt?: string;
};

export type DuplicateReviewStatus =
  | "PENDING"
  | "APPROVED_MERGE"
  | "CONFIRMED_DISTINCT"
  | "REJECTED"
  | "SUPERSEDED";

export type DuplicateReviewItem = {
  id: string;
  candidateEventId: string;
  matchedEventId: string;
  score: number;
  decision: MatchDecision;
  matchingSignals: string[];
  conflictingSignals: string[];
  status: DuplicateReviewStatus;
  detectedAt: string;
};

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "for",
  "in",
  "at",
  "on",
  "and",
  "to",
  "by",
]);

// Unicode-preserving event name normalization (retains Tamil, digits, editions, years).
export function normalizeEventName(raw: string): string {
  return (raw || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[-–—_/]+/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}\s.]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeEventName(raw: string): string[] {
  const norm = normalizeEventName(raw);
  return norm
    .split(" ")
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));
}

// Explicit verified organizer alias mapping only (never invents aliases).
export function normalizeOrganizer(
  raw: string,
  verifiedAliases: Record<string, string> = {},
): string {
  const clean = normalizeEventName(raw).replace(/,.*$/, "").trim();
  if (!clean) return "";
  return verifiedAliases[clean] ? normalizeEventName(verifiedAliases[clean]) : clean;
}

// Safe URL canonicalization: strips tracking params, fragments & trailing slashes,
// preserves meaningful query params and case-sensitive paths.
export function canonicalEventUrl(raw: string): string {
  if (!raw || !/^https?:\/\//i.test(raw)) return "";
  try {
    const u = new URL(raw);
    u.hash = "";
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|ref$|ref_|fbclid$|gclid$|mc_|igshid$)/i.test(key)) {
        u.searchParams.delete(key);
      }
    }
    u.searchParams.sort();
    const path = u.pathname.replace(/\/(overview|amp)\/?$|\/+$/i, "");
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    return host + path + u.search;
  } catch {
    return "";
  }
}

export function extractEdition(name: string): string {
  const m =
    name.match(/\b(?:edition|ed\.?|season|v)\s*(\d+(?:\.\d+)?)\b/i) ||
    name.match(/\b(\d+\.\d+)\b/) ||
    name.match(/\b(\d+)(?:st|nd|rd|th)\s+(?:edition|annual|hackathon)\b/i);
  return m ? m[1] : "";
}

export function extractEventYear(
  name: string,
  start = "",
  end = "",
): string {
  const inName = name.match(/\b(20\d{2})\b/);
  if (inName) return inName[1];
  if (/^\d{4}/.test(end)) return end.slice(0, 4);
  if (/^\d{4}/.test(start)) return start.slice(0, 4);
  return "";
}

export function seriesKey(name: string): string {
  return tokenizeEventName(name)
    .filter((t) => !/^(?:20\d{2}|\d+\.\d+|v\d+|\d+(?:st|nd|rd|th)|edition|season)$/.test(t))
    .join(" ");
}

function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  return inter / (sa.size + sb.size - inter);
}

function sameSeriesIgnoringPrefix(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false;
  const sa = a.join("");
  const sb = b.join("");
  if (sa === sb) return true;
  // Compact check handles "Hack Sprint 3.0" vs "HackSprint 3.0" vs "KAHE HackSprint 3.0"
  return sa.length >= 6 && sb.length >= 6 && (sa.includes(sb) || sb.includes(sa));
}

export function scoreMatch(
  a: EventLike,
  b: EventLike,
  opts: {
    verifiedAliases?: Record<string, string>;
    blockedPairs?: Set<string>;
  } = {},
): MatchEvaluation {
  const pairKey = [a.id, b.id].sort().join("::");
  if (opts.blockedPairs?.has(pairKey)) {
    return {
      score: 0,
      decision: "DISTINCT_EVENT",
      matchingSignals: [],
      conflictingSignals: ["Previously confirmed distinct by reviewer"],
      hardConflict: true,
      automaticMergeAllowed: false,
    };
  }

  const matchingSignals: string[] = [];
  const conflictingSignals: string[] = [];
  let hardConflict = false;
  let score = 0;

  // 1. Official source / URL identity (20 pts)
  const urlA = canonicalEventUrl(a.link || "");
  const urlB = canonicalEventUrl(b.link || "");
  const exactUrl = Boolean(urlA && urlB && urlA === urlB);
  const sameProviderId = Boolean(
    a.providerId &&
      b.providerId &&
      a.providerId === b.providerId &&
      a.sourceListingId &&
      b.sourceListingId &&
      a.sourceListingId === b.sourceListingId,
  );
  const crossRef = Boolean(
    (a.source && urlB && canonicalEventUrl(a.source) === urlB) ||
      (b.source && urlA && canonicalEventUrl(b.source) === urlA),
  );
  if (exactUrl || sameProviderId || crossRef) {
    score += MATCH_WEIGHTS.source;
    matchingSignals.push(
      exactUrl
        ? "Matching canonical official URL"
        : sameProviderId
          ? "Matching provider listing ID"
          : "Verified cross-source reference",
    );
  }

  // 2. Edition & Year (10 pts) — hard conflict on mismatched confirmed edition/year!
  const edA = a.edition || extractEdition(a.name);
  const edB = b.edition || extractEdition(b.name);
  const yrA = a.eventYear || extractEventYear(a.name, a.start, a.end);
  const yrB = b.eventYear || extractEventYear(b.name, b.start, b.end);

  if (edA && edB && edA !== edB) {
    hardConflict = true;
    conflictingSignals.push(`Different editions (${edA} vs ${edB})`);
  } else if (edA && edB && edA === edB) {
    score += MATCH_WEIGHTS.edition * 0.6;
    matchingSignals.push(`Matching edition (${edA})`);
  }

  // Cross-year protection: if start/end spans Dec->Jan, accept overlap with either year.
  const yrsA = new Set(
    [yrA, a.start?.slice(0, 4), a.end?.slice(0, 4)].filter(Boolean) as string[],
  );
  const yrsB = new Set(
    [yrB, b.start?.slice(0, 4), b.end?.slice(0, 4)].filter(Boolean) as string[],
  );
  const yearOverlap = [...yrsA].some((y) => yrsB.has(y));
  if (yrsA.size > 0 && yrsB.size > 0 && !yearOverlap) {
    hardConflict = true;
    conflictingSignals.push(
      `Different event years (${[...yrsA].join("/")} vs ${[...yrsB].join("/")})`,
    );
  } else if (yrsA.size > 0 && yrsB.size > 0 && yearOverlap) {
    // Missing edition contributes NO edition-match evidence; only year evidence scores here.
    score += MATCH_WEIGHTS.edition * 0.4;
    matchingSignals.push("Compatible event year");
  }

  // 3. Organizer identity (20 pts) — hard conflict if two distinct verified organizers
  const orgA = normalizeOrganizer(a.organizer || "", opts.verifiedAliases);
  const orgB = normalizeOrganizer(b.organizer || "", opts.verifiedAliases);
  if (orgA && orgB) {
    if (orgA === orgB) {
      score += MATCH_WEIGHTS.organizer;
      matchingSignals.push("Verified organizer identity");
    } else {
      hardConflict = true;
      conflictingSignals.push(`Different organizers (${a.organizer} vs ${b.organizer})`);
    }
  }

  // 4. Event name similarity (25 pts)
  const tokA = tokenizeEventName(a.name);
  const tokB = tokenizeEventName(b.name);
  const jac = jaccard(tokA, tokB);
  const compactMatch = sameSeriesIgnoringPrefix(tokA, tokB);
  if (normalizeEventName(a.name) === normalizeEventName(b.name)) {
    score += MATCH_WEIGHTS.name;
    matchingSignals.push("Equivalent event title");
  } else if (compactMatch) {
    score += Math.round(MATCH_WEIGHTS.name * 0.92);
    matchingSignals.push("Closely matching event title");
  } else if (jac >= 0.6) {
    score += Math.round(MATCH_WEIGHTS.name * jac);
    matchingSignals.push(`High title token overlap (${Math.round(jac * 100)}%)`);
  }

  // 5. Event dates proximity (15 pts)
  if (a.start && b.start) {
    const diffDays = Math.abs(Date.parse(a.start) - Date.parse(b.start)) / 86400000;
    if (diffDays === 0) {
      score += MATCH_WEIGHTS.dates;
      matchingSignals.push("Matching event start date");
    } else if (diffDays <= 2) {
      score += Math.round(MATCH_WEIGHTS.dates * 0.7);
      matchingSignals.push("Event start dates within 2 days");
    } else if (diffDays > 14 && !exactUrl) {
      conflictingSignals.push(`Start dates differ by ${Math.round(diffDays)} days`);
    }
  }

  // 6. Location (5 pts)
  const cityA = (a.city || "").trim().toLowerCase();
  const cityB = (b.city || "").trim().toLowerCase();
  const countryA = (a.country || "").trim().toLowerCase();
  const countryB = (b.country || "").trim().toLowerCase();
  if (cityA && cityB && cityA === cityB) {
    score += MATCH_WEIGHTS.location;
    matchingSignals.push("Matching city");
  } else if (countryA && countryB && countryA === countryB) {
    score += 2;
    matchingSignals.push("Matching country");
  }

  // 7. Supporting event attributes (5 pts)
  if (a.mode && b.mode && a.mode !== "Unknown" && a.mode === b.mode) {
    score += 3;
    matchingSignals.push("Matching event mode");
  }
  if (a.submission && b.submission && a.submission === b.submission) {
    score += 2;
    matchingSignals.push("Matching submission deadline");
  }

  score = Math.min(100, Math.round(score));
  const hasStrongAnchor = Boolean(
    exactUrl || sameProviderId || crossRef || (orgA && orgA === orgB),
  );
  // A shared URL alone (e.g. a generic homepage) must NOT auto-merge unrelated names.
  const compatibleName =
    normalizeEventName(a.name) === normalizeEventName(b.name) ||
    compactMatch ||
    jac >= 0.5;

  let decision: MatchDecision;
  if (exactUrl && compatibleName && !hardConflict) {
    decision = "EXACT_MATCH";
    score = Math.max(score, 98);
  } else if (hardConflict) {
    decision = "DISTINCT_EVENT";
  } else if (
    score >= MATCH_THRESHOLDS.highConfidence &&
    hasStrongAnchor &&
    compatibleName
  ) {
    decision = "HIGH_CONFIDENCE_MATCH";
  } else if (
    score >= MATCH_THRESHOLDS.possibleDuplicate ||
    (crossRef && compatibleName && !hardConflict)
  ) {
    decision = "POSSIBLE_DUPLICATE";
  } else if (matchingSignals.length === 0) {
    decision = "INSUFFICIENT_EVIDENCE";
  } else {
    decision = "DISTINCT_EVENT";
  }

  const automaticMergeAllowed =
    !hardConflict &&
    hasStrongAnchor &&
    compatibleName &&
    (decision === "EXACT_MATCH" || decision === "HIGH_CONFIDENCE_MATCH");

  return {
    score,
    decision,
    matchingSignals,
    conflictingSignals,
    hardConflict,
    automaticMergeAllowed,
  };
}

// Complementary multi-index candidate selection:
// Combines exact URL, provider ID, cross-ref, organizer+year, seriesKey,
// token bigrams, and bounded token buckets so oversized generic tokens
// NEVER collapse legitimate duplicate discovery to zero.
export function findDuplicateCandidates(
  events: EventLike[],
  opts: {
    verifiedAliases?: Record<string, string>;
    blockedPairs?: Set<string>;
  } = {},
): {
  pairsCompared: number;
  matches: Array<{ a: string; b: string; evaluation: MatchEvaluation }>;
} {
  const buckets = new Map<string, number[]>();
  const addBucket = (key: string, idx: number) => {
    if (!key) return;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(idx);
  };

  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    const url = canonicalEventUrl(e.link || "");
    if (url) addBucket("url:" + url, i);
    const src = canonicalEventUrl(e.source || "");
    if (src) addBucket("url:" + src, i);
    if (e.providerId && e.sourceListingId) {
      addBucket(`pid:${e.providerId}:${e.sourceListingId}`, i);
    }
    const org = normalizeOrganizer(e.organizer || "", opts.verifiedAliases);
    const yr = e.eventYear || extractEventYear(e.name, e.start, e.end);
    if (org && yr) addBucket(`orgyr:${org}:${yr}`, i);
    if (org && e.start) addBucket(`orgdt:${org}:${e.start.slice(0, 7)}`, i);
    const sk = seriesKey(e.name);
    if (sk.length >= 4) addBucket(`sk:${sk}:${yr || "any"}`, i);
    const toks = tokenizeEventName(e.name).filter((t) => t.length >= 4);
    for (const t of toks.slice(0, 3)) {
      addBucket("tok:" + t, i);
    }
    // Character trigram/bigram prefix + start date anchor catches typo/hyphen splits
    const compact = normalizeEventName(e.name).replace(/\s+/g, "");
    if (compact.length >= 6 && e.start) {
      addBucket(`pfx:${compact.slice(0, 6)}:${e.start}`, i);
    }
  }

  const seen = new Set<string>();
  const matches: Array<{ a: string; b: string; evaluation: MatchEvaluation }> = [];
  let pairsCompared = 0;

  for (const [bKey, list] of buckets.entries()) {
    // Never skip exact URL / provider ID buckets; cap only broad fuzzy buckets.
    const isExact = bKey.startsWith("url:") || bKey.startsWith("pid:");
    if (list.length < 2 || (!isExact && list.length > 80)) continue;
    for (let x = 0; x < list.length; x++) {
      for (let y = x + 1; y < list.length; y++) {
        const i = list[x];
        const j = list[y];
        if (i === j || events[i].id === events[j].id) continue;
        const key = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pairsCompared++;
        const evaluation = scoreMatch(events[i], events[j], opts);
        if (
          evaluation.decision === "EXACT_MATCH" ||
          evaluation.decision === "HIGH_CONFIDENCE_MATCH" ||
          evaluation.decision === "POSSIBLE_DUPLICATE"
        ) {
          matches.push({ a: events[i].id, b: events[j].id, evaluation });
        }
      }
    }
  }

  return { pairsCompared, matches };
}

// Cycle-safe alias resolution.
export function resolveCanonicalId(
  eventId: string,
  aliases: Record<string, string>,
): string {
  let cur = eventId;
  const visited = new Set<string>();
  while (aliases[cur] && !visited.has(cur)) {
    visited.add(cur);
    cur = aliases[cur];
  }
  return cur;
}

export function buildMergeRecord(params: {
  canonicalEventId: string;
  mergedEventIds: string[];
  sourceUrls: string[];
  method: "automatic" | "manual";
  evaluation: MatchEvaluation;
  now: string;
  reviewer?: string;
}): MergeRecord {
  return {
    mergeId: `mrg-${params.canonicalEventId}-${params.mergedEventIds.join("_")}`,
    canonicalEventId: params.canonicalEventId,
    mergedEventIds: [...new Set(params.mergedEventIds)],
    sourceUrls: [...new Set(params.sourceUrls.filter(Boolean))],
    mergedAt: params.now,
    method: params.method,
    score: params.evaluation.score,
    reasons: params.evaluation.matchingSignals,
    reviewer: params.reviewer,
    algorithmVersion: MERGE_ALGO_VERSION,
  };
}

export function reverseMerge(
  record: MergeRecord,
  aliases: Record<string, string>,
  blockedPairs: Set<string>,
  now: string,
): {
  record: MergeRecord;
  aliases: Record<string, string>;
  blockedPairs: Set<string>;
} {
  const nextAliases = { ...aliases };
  const nextBlocked = new Set(blockedPairs);
  for (const mid of record.mergedEventIds) {
    if (nextAliases[mid] === record.canonicalEventId) {
      delete nextAliases[mid];
    }
    nextBlocked.add([record.canonicalEventId, mid].sort().join("::"));
  }
  return {
    record: { ...record, reversed: true, reversedAt: now },
    aliases: nextAliases,
    blockedPairs: nextBlocked,
  };
}

// Lossless personal metadata merger: never silently drops either bookmark, category, or note.
export function mergePersonalMetadataLossless(
  a?: { saved?: boolean; category?: string; notes?: string },
  b?: { saved?: boolean; category?: string; notes?: string },
): {
  saved: boolean;
  category: string;
  notes: string;
  preservedCategories: string[];
  hasCategoryConflict: boolean;
} {
  const saved = Boolean(a?.saved || b?.saved);
  const cats = [...new Set([a?.category, b?.category].map((c) => (c || "").trim()).filter(Boolean))];
  const noteParts = [a?.notes, b?.notes]
    .map((n) => (n || "").trim())
    .filter(Boolean);
  const uniqueNotes = [...new Set(noteParts)];
  return {
    saved,
    category: cats[0] || "",
    notes: uniqueNotes.join("\n---\n"),
    preservedCategories: cats,
    hasCategoryConflict: cats.length > 1,
  };
}

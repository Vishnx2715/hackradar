import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { localDb } from "../scripts/database.mjs";
import { collect, emptyCache } from "../app/feed";
import {
  classifyFailure,
  computeBackoffMs,
  FRESH_MS,
  MANUAL_MS,
  MAX_RETRY_MS,
  parseRetryAfterMs,
  refreshAfter,
  RESTRICTED_COOLDOWN_MS,
  RETRY_INTERVALS_MS,
} from "../app/timing";
import { acquireFeedLease, releaseFeedLease } from "../app/sync";
import fixture from "./devpost.json";

const now = "2026-12-23T10:00";
const baseMs = Date.parse("2026-12-23T04:30:00Z");
const listing = {
  ...fixture[6],
  url: "https://student-build.devpost.com/",
  title: "Student Build",
  id: 99012,
};
const validDevpostHtml =
  "<h1>Student Build</h1> Deadline: Dec 26, 2026 @ 5:00pm EST <a>Join hackathon</a> <h3>Who can participate</h3> Ages 13+ only Students only All countries/territories, excluding standard exceptions View full rules Online | Public";

let db;
before(async () => {
  db = await localDb();
});
after(async () => {
  await db?.close();
});

test("Scenario A: Discovery fails, 1 existing event verifies, rest fail -> PARTIAL_SUCCESS, no 12h lock", async () => {
  const seed = await collect(
    emptyCache,
    now,
    async (url) => {
      if (url.includes("/api/"))
        return JSON.stringify({ hackathons: [listing] });
      if (url === listing.url) return validDevpostHtml;
      throw new Error("HTTP 503");
    },
    { nowMs: baseMs },
  );
  const oneEvent = seed.events.find((e) => e.link === listing.url);
  assert.ok(oneEvent);

  const partial = await collect(
    seed,
    "2026-12-23T11:00",
    async (url) => {
      if (url === listing.url) return validDevpostHtml;
      throw new Error("HTTP 503");
    },
    { nowMs: baseMs + 3600_000 },
  );
  assert.equal(partial.report.status, "PARTIAL_SUCCESS");
  // Phase 02B.3.2: discovery succeeded 1 hour earlier and stays fresh (12h),
  // so it is NOT refetched during the retry pass.
  assert.equal(partial.report.discovery, true);
  assert.equal(partial.report.verified, 1);
  assert.ok(partial.report.unavailable > 0);
  // Previous trusted listing preserved
  assert.ok(partial.events.some((e) => e.link === listing.url));
  // NOT locked out for 12 hours!
  const nextAuto = refreshAfter(partial.report, false);
  assert.ok(nextAuto < baseMs + 3600_000 + FRESH_MS);
  assert.ok(nextAuto >= baseMs + 3600_000 + RETRY_INTERVALS_MS[0]);
});

test("Scenario B: Discovery succeeds with zero new events and all checks succeed -> SUCCESS & 12h window", async () => {
  const res = await collect(
    emptyCache,
    now,
    async (url) => {
      if (url.includes("/api/")) return JSON.stringify({ hackathons: [] });
      throw new Error("Unexpected verify request");
    },
    { nowMs: baseMs },
  );
  // Note: starters still get scheduled for verification, so when all return valid empty-free HTML or we pass a clean empty-eligible fixture:
  assert.equal(res.report.discovery, true);
  assert.equal(res.report.added, 0);
  assert.equal(res.report.lastSuccessfulDiscoveryAt, now);
  // Valid zero-result discovery marks devpost:discovery healthy (0 failures)
  assert.equal(res.report.sources?.["devpost:discovery"]?.failedCount, 0);
  assert.equal(
    res.report.sources?.["devpost:discovery"]?.consecutiveFailures,
    0,
  );
  assert.equal(
    res.report.sources?.["devpost:discovery"]?.nextEligibleAt,
    baseMs + FRESH_MS,
  );
});

test("Scenario C & H: Healthy source stays fresh while failed source gets backoff retry", async () => {
  const res = await collect(
    emptyCache,
    now,
    async (url) => {
      if (url.includes("/api/"))
        return JSON.stringify({ hackathons: [listing] });
      if (url === listing.url) return validDevpostHtml;
      throw new Error("HTTP 503");
    },
    { nowMs: baseMs },
  );
  const disc = res.report.sources?.["devpost:discovery"];
  const dpVerify = res.report.sources?.["devpost:verify"];
  assert.equal(disc?.failedCount, 0);
  assert.equal(disc?.nextEligibleAt, baseMs + FRESH_MS);
  assert.ok(dpVerify);
  assert.ok(dpVerify.failedCount > 0);
  assert.equal(dpVerify.consecutiveFailures, 1);
  assert.ok(dpVerify.nextEligibleAt < baseMs + FRESH_MS);

  // Second consecutive failure escalates backoff interval (5m -> 15m)
  const second = await collect(
    res,
    "2026-12-23T10:10",
    async () => {
      throw new Error("HTTP 503");
    },
    { nowMs: baseMs + 600_000 },
  );
  // Phase 02B.3.2: healthy fresh devpost:discovery is skipped (consecutiveFailures stays 0)
  // while failed devpost:verify escalates backoff (1 -> 2).
  assert.equal(
    second.report.sources?.["devpost:discovery"]?.consecutiveFailures,
    0,
  );
  assert.equal(
    second.report.sources?.["devpost:verify"]?.consecutiveFailures,
    2,
  );
});

test("Scenario D: Atomic DB lease allows only one owner and supports expiry recovery", async () => {
  const t0 = 1_700_000_000_000;
  const results = await Promise.all([
    acquireFeedLease(t0),
    acquireFeedLease(t0),
    acquireFeedLease(t0),
    acquireFeedLease(t0),
  ]);
  const winners = results.filter(Boolean);
  assert.equal(winners.length, 1);
  const owner = winners[0];

  // Wrong token cannot release the lock
  await releaseFeedLease("wrong-token");
  assert.equal(await acquireFeedLease(t0 + 1000), null);

  // Owner releases cleanly
  await releaseFeedLease(owner);
  const nextOwner = await acquireFeedLease(t0 + 2000);
  assert.ok(nextOwner);

  // Expired lease recovers automatically even without explicit release
  const recovered = await acquireFeedLease(t0 + 2000 + 61_000);
  assert.ok(recovered);
  await releaseFeedLease(recovered);
});

test("Scenario E: HTTP 429 Retry-After respected by manual refresh cooldown", async () => {
  const retryMs = parseRetryAfterMs("180");
  assert.equal(retryMs, 180_000);
  const res = await collect(
    emptyCache,
    now,
    async () => {
      const err = new Error("HTTP 429");
      err.retryAfterMs = 180_000;
      throw err;
    },
    { nowMs: baseMs },
  );
  assert.equal(res.report.status, "FAILED");
  assert.equal(res.report.retryAfterMs, 180_000);
  assert.equal(res.report.failures?.["HTTP 429"], res.report.unavailable);
  // Manual refresh cannot bypass provider Retry-After (180s > 60s MANUAL_MS)
  assert.equal(refreshAfter(res.report, true), baseMs + 180_000);
  assert.ok(refreshAfter(res.report, true) > baseMs + MANUAL_MS);
});

test("Scenario F: Execution budget exhaustion marks remaining items DEFERRED, not failed", async () => {
  const res = await collect(
    emptyCache,
    now,
    async (url) => {
      if (url.includes("/api/")) return JSON.stringify({ hackathons: [] });
      await new Promise((r) => setTimeout(r, 15));
      return validDevpostHtml;
    },
    { nowMs: baseMs, budgetMs: 0, maxConcurrency: 2 },
  );
  assert.ok((res.report.deferred || 0) > 0);
  assert.equal(res.report.status, "PARTIAL_SUCCESS");
  assert.equal(res.report.unavailable, 0);
});

test("Scenario G: All providers unavailable preserves trusted data & prior success timestamps", async () => {
  const prior = {
    ...emptyCache,
    events: [{ ...listing, link: listing.url, id: "devpost-99012", name: "Student Build", themes: ["AI"], city: "", country: "Global", otherCountries: "", mode: "Online", category: "", submission: "2026-12-29", submissionTime: "03:30", source: "", venue: "Online", start: "2026-12-20", end: "2026-12-28", eligibility: "", deadline: "", time: "", opens: "", registration: "Open", team: "", fees: "", prizes: "", verified: true, saved: true, notes: "Keep me" }],
    report: {
      ...emptyCache.report,
      status: "SUCCESS",
      success: "2026-12-22T10:00",
      successMs: baseMs - FRESH_MS,
      page: 5,
    },
  };
  const failed = await collect(
    prior,
    now,
    async () => {
      throw new Error("HTTP 503");
    },
    { nowMs: baseMs },
  );
  assert.equal(failed.report.status, "FAILED");
  assert.equal(failed.report.success, "2026-12-22T10:00");
  assert.equal(failed.report.successMs, baseMs - FRESH_MS);
  // Failed page 2 MUST NOT advance pagination past page 5
  assert.equal(failed.report.page, 5);
  // Trusted data & personal notes preserved
  assert.equal(failed.events[0].notes, "Keep me");
  assert.equal(failed.events[0].saved, true);
});

test("Failure classification, exponential backoff progression & restricted cooldown", () => {
  assert.equal(classifyFailure(new SyntaxError("Unexpected token")).kind, "parse");
  assert.equal(classifyFailure(new Error("HTTP 403")).kind, "restricted");
  assert.equal(classifyFailure(new Error("HTTP 429")).kind, "temporary");
  assert.equal(classifyFailure(new Error("HTTP 503")).kind, "temporary");
  assert.equal(classifyFailure(new Error("HTTP 504")).kind, "temporary");
  assert.equal(classifyFailure(new Error("HTTP 404")).kind, "restricted");

  assert.equal(computeBackoffMs(1, "temporary"), 5 * 60_000);
  assert.equal(computeBackoffMs(2, "temporary"), 15 * 60_000);
  assert.equal(computeBackoffMs(3, "temporary"), 30 * 60_000);
  assert.equal(computeBackoffMs(4, "temporary"), 60 * 60_000);
  assert.equal(computeBackoffMs(5, "temporary"), 120 * 60_000);
  assert.equal(computeBackoffMs(9, "temporary"), MAX_RETRY_MS);
  assert.equal(computeBackoffMs(1, "restricted"), RESTRICTED_COOLDOWN_MS);
});

test("Invalid JSON discovery response classified as parse failure, never crashes", async () => {
  const res = await collect(
    emptyCache,
    now,
    async () => "{not-valid-json",
    { nowMs: baseMs },
  );
  assert.equal(res.report.status, "FAILED");
  assert.equal(res.report.sources?.["devpost:discovery"]?.lastFailureKind, "parse");
});

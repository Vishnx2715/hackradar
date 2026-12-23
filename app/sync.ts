import crypto from "node:crypto";
import {
  BACKOFF_MS,
  FRESH_MS,
  LEASE_MS,
  refreshAfter,
  type RefreshStatus,
  type SyncResult,
} from "./timing.js";
import { cleanup } from "./security.js";
import { getDb } from "../db/index.js";
import { boards } from "../db/schema.js";
import { and, eq } from "drizzle-orm";
import { collect, emptyCache, type Cache } from "./feed.js";
import { nowIST } from "./data.js";

const id = "public-feed-v3";
const leaseId = "feed-lease-v1";

type LeaseRecord = {
  token: string;
  expiresAt: number;
};

// Atomic database-backed lease with unique owner token & bounded lifetime.
// Avoids permanent locks after serverless crashes and prevents stale releases.
export async function acquireFeedLease(now = Date.now()): Promise<string | null> {
  const db = getDb();
  const token = crypto.randomUUID();
  const nextPayload = JSON.stringify({
    token,
    expiresAt: now + LEASE_MS,
  } satisfies LeaseRecord);

  const [existing] = await db.select().from(boards).where(eq(boards.id, leaseId));
  if (!existing) {
    const inserted = await db
      .insert(boards)
      .values({ id: leaseId, revision: 1, payload: nextPayload })
      .onConflictDoNothing()
      .returning({ id: boards.id });
    return inserted.length > 0 ? token : null;
  }

  let parsed: LeaseRecord | null = null;
  try {
    parsed = JSON.parse(existing.payload) as LeaseRecord;
  } catch {
    parsed = null;
  }
  if (parsed && parsed.expiresAt > now) {
    return null;
  }

  const updated = await db
    .update(boards)
    .set({ revision: existing.revision + 1, payload: nextPayload })
    .where(and(eq(boards.id, leaseId), eq(boards.revision, existing.revision)))
    .returning({ id: boards.id });
  return updated.length > 0 ? token : null;
}

export async function releaseFeedLease(token: string) {
  const db = getDb();
  const [existing] = await db.select().from(boards).where(eq(boards.id, leaseId));
  if (!existing) return;
  try {
    const parsed = JSON.parse(existing.payload) as LeaseRecord;
    if (parsed.token !== token) return;
  } catch {
    return;
  }
  await db
    .update(boards)
    .set({
      revision: existing.revision + 1,
      payload: JSON.stringify({ token: "", expiresAt: 0 } satisfies LeaseRecord),
    })
    .where(and(eq(boards.id, leaseId), eq(boards.revision, existing.revision)));
}

export async function readCache() {
  const [row] = await getDb().select().from(boards).where(eq(boards.id, id));
  return {
    revision: row?.revision || 0,
    cache: row ? (JSON.parse(row.payload) as Cache) : emptyCache,
  };
}

function nextEligibility(cache: Cache, now: number): number {
  const status: RefreshStatus = cache.report.status || "NEVER_CHECKED";
  if (status === "SUCCESS") return now + FRESH_MS;
  if (status === "DEFERRED") return now + BACKOFF_MS;
  const sourceTimes = Object.values(cache.report.sources || {})
    .filter((s) => s.consecutiveFailures > 0 && s.nextEligibleAt)
    .map((s) => s.nextEligibleAt!);
  if (sourceTimes.length > 0) return Math.min(...sourceTimes);
  return now + BACKOFF_MS;
}

export async function synchronize(
  manual = false,
): Promise<{ cache: Cache; result: SyncResult }> {
  const { revision, cache } = await readCache();
  const started = Date.now();
  if (started < refreshAfter(cache.report, manual)) {
    return { cache, result: manual ? "cooldown" : "cached" };
  }
  const leaseToken = await acquireFeedLease(started);
  if (!leaseToken) {
    return { cache: (await readCache()).cache, result: "busy" };
  }
  try {
    const next = await collect(cache, nowIST());
    const finished = Date.now();
    next.report.attemptMs = started;
    next.report.durationMs = finished - started;
    // ONLY mark global successMs on a true SUCCESS (never on PARTIAL_SUCCESS or FAILED).
    if (next.report.status === "SUCCESS") {
      next.report.successMs = finished;
    } else {
      next.report.successMs = cache.report.successMs;
    }
    if (next.report.discovery) {
      next.report.lastSuccessfulDiscoveryMs = finished;
    } else {
      next.report.lastSuccessfulDiscoveryMs =
        cache.report.lastSuccessfulDiscoveryMs;
    }
    if (next.report.verified > 0) {
      next.report.lastSuccessfulVerificationMs = finished;
    } else {
      next.report.lastSuccessfulVerificationMs =
        cache.report.lastSuccessfulVerificationMs;
    }
    next.report.nextEligibleAt = nextEligibility(next, finished);
    if (!(await writeCacheIfLeaseOwner(revision, next, leaseToken))) {
      return { cache: (await readCache()).cache, result: "conflict" };
    }
    await cleanup().catch(() =>
      console.warn("Expired records cleanup deferred"),
    );
    const result: SyncResult =
      next.report.status === "DEFERRED" ? "deferred" : "checked";
    return { cache: next, result };
  } finally {
    await releaseFeedLease(leaseToken).catch(() => {});
  }
}

export async function writeCacheIfLeaseOwner(
  revision: number,
  next: Cache,
  leaseToken: string,
): Promise<boolean> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [leaseRow] = await tx
      .select()
      .from(boards)
      .where(eq(boards.id, leaseId));
    if (!leaseRow) return false;
    let lease: LeaseRecord | null = null;
    try {
      lease = JSON.parse(leaseRow.payload) as LeaseRecord;
    } catch {
      return false;
    }
    // Fencing check: expired or superseded lease owners can NEVER commit stale cache results.
    if (!lease || lease.token !== leaseToken || lease.expiresAt <= Date.now()) {
      return false;
    }
    const data = { revision: revision + 1, payload: JSON.stringify(next) };
    const saved = revision
      ? await tx
          .update(boards)
          .set(data)
          .where(and(eq(boards.id, id), eq(boards.revision, revision)))
          .returning({ id: boards.id })
      : await tx
          .insert(boards)
          .values({ ...data, id })
          .onConflictDoNothing()
          .returning({ id: boards.id });
    return saved.length > 0;
  });
}

export async function writeCache(revision: number, next: Cache) {
  const db = getDb(),
    data = { revision: revision + 1, payload: JSON.stringify(next) };
  const saved = revision
    ? await db
        .update(boards)
        .set(data)
        .where(and(eq(boards.id, id), eq(boards.revision, revision)))
        .returning({ id: boards.id })
    : await db
        .insert(boards)
        .values({ ...data, id })
        .onConflictDoNothing()
        .returning({ id: boards.id });
  return saved.length > 0;
}

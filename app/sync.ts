import { refreshAfter, type SyncResult } from "./timing.js";
import { take, cleanup } from "./security.js";
import { getDb } from "../db/index.js";
import { boards } from "../db/schema.js";
import { and, eq } from "drizzle-orm";
import { collect, emptyCache, type Cache } from "./feed.js";
import { nowIST } from "./data.js";
const id = "public-feed-v3";
export async function readCache() {
  const [row] = await getDb().select().from(boards).where(eq(boards.id, id));
  return {
    revision: row?.revision || 0,
    cache: row ? (JSON.parse(row.payload) as Cache) : emptyCache,
  };
}
export async function synchronize(
  manual = false,
): Promise<{ cache: Cache; result: SyncResult }> {
  const { revision, cache } = await readCache();
  const started = Date.now();
  if (started < refreshAfter(cache.report, manual))
    return { cache, result: manual ? "cooldown" : "cached" };
  // Atomic database lease across instances; simultaneous sign-ins share one batch.
  if (!(await take("feed:run", 1, 60)))
    return { cache: (await readCache()).cache, result: "busy" };
  const next = await collect(cache, nowIST());
  next.report.attemptMs = started;
  next.report.successMs = next.report.verified
    ? Date.now()
    : cache.report.successMs;
  if (!(await writeCache(revision, next)))
    return { cache: (await readCache()).cache, result: "conflict" };
  await cleanup().catch(() => console.warn("Expired records cleanup deferred"));
  return { cache: next, result: "checked" };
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

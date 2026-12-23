import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
import {
  acquireFeedLease,
  readCache,
  releaseFeedLease,
  writeCacheIfLeaseOwner,
} from "../app/sync.ts";
import { emptyCache } from "../app/feed.ts";
import { findDuplicateCandidates, scoreMatch } from "../app/deduplication.ts";

const origin = "https://app.example.test";
const password = "Aa1" + randomUUID();
let db, adminCookie, adminId;

const req = (path, cookie = "", body, method = body === undefined ? "GET" : "POST") =>
  serve(
    new Request(origin + path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );

const putFixture = (id, payload) =>
  db.query(
    "INSERT INTO hackradar.boards(id,revision,payload) VALUES ($1,1,$2) ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload,revision=hackradar.boards.revision+1",
    [id, JSON.stringify(payload)],
  );

before(async () => {
  process.env.REGISTRATION_POLICY = "open";
  db = await localDb();
  const res = await req("/api/auth/register", "", {
    name: "TxAdmin",
    email: "txadmin@example.org",
    password,
  });
  assert.equal(res.status, 201);
  adminCookie = res.headers.get("set-cookie").split(";")[0];
  adminId = (await res.json()).user.id;
  await db.query(
    "INSERT INTO hackradar.admins(user_id, granted_at) VALUES ($1,'fixture')",
    [adminId],
  );
});

after(async () => {
  await db?.close();
});

test("Atomic backup restore rolls back cleanly on concurrent chat change (DB-backed storeRevisions)", async () => {
  await putFixture("chat:team", { messages: [{ id: "m1", text: "original" }] });
  const beforeBoard = await (await req("/api/board", adminCookie)).json();
  const backup = await (
    await req("/api/backup?scope=admin", adminCookie)
  ).json();
  const preview = await (
    await req("/api/backup", adminCookie, {
      mode: "preview",
      strategy: "replace",
      backup,
    })
  ).json();
  assert.ok(preview.storeRevisions && preview.storeRevisions["chat:team"] >= 1);

  // Concurrent chat write happens between preview and apply
  await putFixture("chat:team", {
    messages: [
      { id: "m1", text: "original" },
      { id: "m2", text: "concurrent-new" },
    ],
  });

  // Apply using explicit storeRevisions (simulating a different serverless instance)
  const applyRes = await req("/api/backup", adminCookie, {
    mode: "apply",
    strategy: "replace",
    confirm: true,
    expectedRevision: preview.revision,
    storeRevisions: preview.storeRevisions,
    backup,
  });
  assert.equal(applyRes.status, 409);

  // Verify personal board revision AND concurrent chat message are untouched
  const afterBoard = await (await req("/api/board", adminCookie)).json();
  assert.equal(afterBoard.revision, beforeBoard.revision);
  const afterBackup = await (
    await req("/api/backup?scope=admin", adminCookie)
  ).json();
  assert.deepEqual(
    afterBackup.chats.team.map((m) => m.id),
    ["m1", "m2"],
  );
});

test("Lease ownership fencing prevents expired or superseded worker from committing stale cache", async () => {
  const now = Date.now();
  const token1 = await acquireFeedLease(now - 120_000); // already expired
  assert.ok(token1);
  // Worker 2 legitimately takes over the expired lease
  const token2 = await acquireFeedLease(now);
  assert.ok(token2 && token2 !== token1);

  const { revision } = await readCache();
  // Worker 1 attempts late commit -> BLOCKED by fencing check
  const staleCommit = await writeCacheIfLeaseOwner(
    revision,
    { ...emptyCache, report: { ...emptyCache.report, attempt: "stale" } },
    token1,
  );
  assert.equal(staleCommit, false);

  // Worker 2 commits cleanly -> ALLOWED
  const validCommit = await writeCacheIfLeaseOwner(
    revision,
    { ...emptyCache, report: { ...emptyCache.report, attempt: "fresh" } },
    token2,
  );
  assert.equal(validCommit, true);
  assert.equal((await readCache()).cache.report.attempt, "fresh");
  await releaseFeedLease(token2);
});

test("500-pair independently labeled duplicate benchmark via findDuplicateCandidates (exact pair IDs)", () => {
  const events = [];
  const expectedDupPairs = new Set();
  const expectedDistinctPairs = new Set();
  const expectedAmbigPairs = new Set();
  const pk = (a, b) => [a, b].sort().join("::");

  // 200 confirmed duplicates (exact URL / cross-ref)
  for (let i = 0; i < 200; i++) {
    const a = {
      id: `dupA-${i}`,
      name: `TN Civic Sprint ${i} 2027`,
      link: `https://tncivic-${i}.example.org/?utm_source=x`,
      organizer: `TNOrg${i}`,
      start: "2027-02-10",
      city: "Chennai",
      country: "India",
      mode: "Offline",
    };
    const b = {
      ...a,
      id: `dupB-${i}`,
      name: `TN Civic-Sprint ${i} 2027`,
      link: `https://tncivic-${i}.example.org/`,
    };
    events.push(a, b);
    expectedDupPairs.add(pk(a.id, b.id));
  }

  // 200 confirmed distinct pairs (different colleges / different years)
  for (let i = 0; i < 200; i++) {
    const a = {
      id: `distA-${i}`,
      name: i % 2 === 0 ? `AnnualFest ${i} 2026` : `CampusHack ${i} 2027`,
      link: `https://dist-a-${i}.example.org/`,
      organizer: i % 2 === 0 ? `Uni${i}` : `UniA${i}`,
      start: i % 2 === 0 ? "2026-03-01" : "2027-03-01",
    };
    const b = {
      id: `distB-${i}`,
      name: i % 2 === 0 ? `AnnualFest ${i} 2027` : `CampusHack ${i} 2027`,
      link: i % 2 === 0 ? `https://dist-a-${i}.example.org/` : `https://dist-b-${i}.example.org/`,
      organizer: i % 2 === 0 ? `Uni${i}` : `UniB${i}`,
      start: "2027-03-01",
    };
    events.push(a, b);
    expectedDistinctPairs.add(pk(a.id, b.id));
  }

  // 100 ambiguous pairs (missing organizer, no URL anchor)
  for (let i = 0; i < 100; i++) {
    const a = { id: `ambA-${i}`, name: `OpenBuild ${i}`, start: "2027-04-01", city: "Coimbatore" };
    const b = { id: `ambB-${i}`, name: `OpenBuild ${i}`, start: "2027-04-01", city: "Coimbatore" };
    events.push(a, b);
    expectedAmbigPairs.add(pk(a.id, b.id));
  }

  const t0 = performance.now();
  const scan = findDuplicateCandidates(events);
  const ms = (performance.now() - t0).toFixed(1);

  const foundPairs = new Set(scan.matches.map((m) => pk(m.a, m.b)));
  let selfMatches = 0;
  let dupCandFound = 0;
  let fpAuto = 0;
  let ambAuto = 0;

  for (const m of scan.matches) {
    if (m.a === m.b) selfMatches++;
    const key = pk(m.a, m.b);
    if (expectedDistinctPairs.has(key) && m.evaluation.automaticMergeAllowed) fpAuto++;
    if (expectedAmbigPairs.has(key) && m.evaluation.automaticMergeAllowed) ambAuto++;
  }
  for (const p of expectedDupPairs) {
    if (foundPairs.has(p)) dupCandFound++;
  }

  // Double-check no false auto-merge on distinct or ambiguous pairs
  for (const p of expectedDistinctPairs) {
    const [aId, bId] = p.split("::");
    const evA = events.find((e) => e.id === aId);
    const evB = events.find((e) => e.id === bId);
    if (scoreMatch(evA, evB).automaticMergeAllowed) fpAuto++;
  }

  assert.equal(selfMatches, 0);
  assert.equal(fpAuto, 0);
  assert.equal(ambAuto, 0);
  assert.equal(dupCandFound, 200);
  console.log(
    `BENCH_500 candRecall=${(dupCandFound / 200).toFixed(2)} pairsCompared=${scan.pairsCompared} found=${dupCandFound}/200 fpAuto=${fpAuto} ambAuto=${ambAuto} self=${selfMatches} ms=${ms}`,
  );
});

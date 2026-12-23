import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
import {
  findDuplicateCandidates,
  scoreMatch,
} from "../app/deduplication";

const origin = "https://app.example.test";
const password = "Aa1" + randomUUID();
let db, adminCookie, userCookie, adminId;

const req = (path, cookie = "", body, method = body === undefined ? "GET" : "POST") =>
  serve(
    new Request(origin + path, {
      method,
      headers: {
        "content-type": "application/json",
        origin,
        cookie,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );

before(async () => {
  process.env.REGISTRATION_POLICY = "open";
  db = await localDb();
  const rAdmin = await req("/api/auth/register", "", {
    name: "IntelAdmin",
    email: "inteladmin@example.org",
    password,
  });
  adminCookie = rAdmin.headers.get("set-cookie").split(";")[0];
  adminId = (await rAdmin.json()).user.id;
  await db.query(
    "INSERT INTO hackradar.admins(user_id, granted_at, granted_by) VALUES ($1,$2,'test-owner')",
    [adminId, new Date().toISOString()],
  );
  await db.query(
    "INSERT INTO hackradar.reviewers(user_id) VALUES ($1)",
    [adminId],
  );
  const rUser = await req("/api/auth/register", "", {
    name: "IntelUser",
    email: "inteluser@example.org",
    password,
  });
  userCookie = rUser.headers.get("set-cookie").split(";")[0];
});

after(async () => {
  await db?.close();
});

test("Persistent /api/intelligence: approveMerge, reverseMerge, confirmDistinct & RBAC", async () => {
  // Seed two duplicate events in public-feed-v3
  const baseEv = {
    id: "ev-alpha",
    name: "Campus Hack 2027",
    themes: ["AI"],
    city: "Coimbatore",
    country: "India",
    otherCountries: "",
    mode: "Offline",
    category: "",
    submission: "",
    submissionTime: "",
    source: "",
    venue: "Main Hall",
    start: "2027-02-10",
    end: "2027-02-11",
    eligibility: "Students",
    deadline: "2027-01-31",
    time: "23:59",
    opens: "",
    registration: "Open",
    link: "https://campushack.example.org/",
    team: "2-4",
    fees: "",
    prizes: "",
    verified: true,
    saved: false,
    notes: "",
  };
  await db.query(
    "INSERT INTO hackradar.boards(id, revision, payload) VALUES ($1, 1, $2) ON CONFLICT (id) DO UPDATE SET payload=EXCLUDED.payload, revision=hackradar.boards.revision+1",
    [
      "public-feed-v3",
      JSON.stringify({
        report: {
          attempt: "",
          success: "",
          page: 1,
          verified: 0,
          added: 0,
          unavailable: 0,
          review: 0,
          scanned: 0,
          discovery: false,
          log: [],
          alerts: [],
        },
        events: [
          baseEv,
          { ...baseEv, id: "ev-beta", link: "https://campushack.example.org/?utm_source=x" },
        ],
        hashes: {},
        offset: 0,
        duplicateQueue: [
          {
            id: "dup-ev-alpha::ev-beta",
            candidateEventId: "ev-alpha",
            matchedEventId: "ev-beta",
            score: 98,
            decision: "EXACT_MATCH",
            matchingSignals: ["Matching canonical official URL"],
            conflictingSignals: [],
            status: "PENDING",
            detectedAt: "2026-12-24T00:00",
          },
        ],
      }),
    ],
  );

  // Ordinary user CANNOT mutate global merges (403)
  assert.equal(
    (
      await req("/api/intelligence", userCookie, {
        action: "approveMerge",
        canonicalEventId: "ev-alpha",
        mergedEventId: "ev-beta",
      })
    ).status,
    403,
  );

  // Admin approves merge -> persisted in DB
  const mergeRes = await req("/api/intelligence", adminCookie, {
    action: "approveMerge",
    canonicalEventId: "ev-alpha",
    mergedEventId: "ev-beta",
  });
  assert.equal(mergeRes.status, 200);
  const merged = await mergeRes.json();
  assert.equal(merged.aliases["ev-beta"], "ev-alpha");
  assert.equal(merged.merges.length, 1);

  // Cycle check rejected
  assert.equal(
    (
      await req("/api/intelligence", adminCookie, {
        action: "approveMerge",
        canonicalEventId: "ev-beta",
        mergedEventId: "ev-alpha",
      })
    ).status,
    400,
  );

  // Reverse merge -> restores identity & blocks immediate automatic re-merge
  const revRes = await req("/api/intelligence", adminCookie, {
    action: "reverseMerge",
    mergeId: merged.merges[0].mergeId,
  });
  assert.equal(revRes.status, 200);
  const reversed = await revRes.json();
  assert.equal(reversed.aliases["ev-beta"], undefined);
  assert.ok(reversed.blockedPairs.includes("ev-alpha::ev-beta"));

  // Confirm distinct persists
  assert.equal(
    (
      await req("/api/intelligence", adminCookie, {
        action: "confirmDistinct",
        eventA: "ev-alpha",
        eventB: "ev-gamma",
      })
    ).status,
    200,
  );
  // Ordinary users do not receive internal reviewer queue / blockedPairs
  const userState = await (await req("/api/intelligence", userCookie)).json();
  assert.deepEqual(userState.blockedPairs, []);
  assert.deepEqual(userState.duplicateQueue, []);
  // Admin sees persisted distinct decision
  const finalState = await (await req("/api/intelligence", adminCookie)).json();
  assert.ok(finalState.blockedPairs.includes("ev-alpha::ev-gamma"));
});

test("250-pair labeled evaluation dataset (100 dupe, 100 distinct, 50 ambiguous)", () => {
  let candHits = 0,
    tp = 0,
    fp = 0,
    tn = 0,
    fn = 0,
    reviewCount = 0;

  // 100 confirmed duplicate pairs
  for (let i = 0; i < 100; i++) {
    const a = {
      id: `dA-${i}`,
      name: `TamilNadu BuildFest ${i} 2027`,
      link: `https://buildfest-${i}.org/?utm_source=ig`,
      organizer: `TNOrg${i}`,
      start: "2027-02-10",
      city: "Chennai",
      country: "India",
      mode: "Offline",
    };
    const b = {
      ...a,
      id: `dB-${i}`,
      name: `TamilNadu Build-Fest ${i} 2027`,
      link: `https://buildfest-${i}.org/`,
    };
    const ev = scoreMatch(a, b);
    if (ev.automaticMergeAllowed) {
      tp++;
      candHits++;
    } else if (ev.decision === "POSSIBLE_DUPLICATE") {
      reviewCount++;
      candHits++;
      fn++;
    } else {
      fn++;
    }
  }

  // 100 confirmed distinct pairs (different colleges / different editions / different years)
  for (let i = 0; i < 100; i++) {
    const a = {
      id: `uA-${i}`,
      name: i % 2 === 0 ? `CodeSprint ${i} 2026` : `CampusHack ${i} 2027`,
      link: `https://uniq-a-${i}.org/`,
      organizer: i % 2 === 0 ? `CollegeA${i}` : `CollegeA${i}`,
      start: i % 2 === 0 ? "2026-03-01" : "2027-03-01",
    };
    const b = {
      id: `uB-${i}`,
      name: i % 2 === 0 ? `CodeSprint ${i} 2027` : `CampusHack ${i} 2027`,
      link: i % 2 === 0 ? `https://uniq-a-${i}.org/` : `https://uniq-b-${i}.org/`,
      organizer: i % 2 === 0 ? `CollegeA${i}` : `CollegeB${i}`,
      start: "2027-03-01",
    };
    const ev = scoreMatch(a, b);
    if (ev.automaticMergeAllowed) fp++;
    else tn++;
  }

  // 50 ambiguous / missing-organizer pairs
  let ambAuto = 0;
  for (let i = 0; i < 50; i++) {
    const a = { id: `mA-${i}`, name: `AI Sprint ${i}`, start: "2027-04-01", city: "Coimbatore" };
    const b = { id: `mB-${i}`, name: `AI Sprint ${i}`, start: "2027-04-01", city: "Coimbatore" };
    const ev = scoreMatch(a, b);
    if (ev.automaticMergeAllowed) ambAuto++;
  }

  const precision = tp / Math.max(1, tp + fp);
  const recall = tp / 100;
  assert.equal(fp, 0, "Expected zero false positive auto-merges");
  assert.equal(ambAuto, 0, "Ambiguous pairs without anchor must never auto-merge");
  assert.equal(tp, 100);
  console.log(
    `QUALITY_250 candRecall=${(candHits / 100).toFixed(2)} autoPrec=${precision.toFixed(2)} autoRecall=${recall.toFixed(2)} tp=${tp} fp=${fp} tn=${tn} fn=${fn} ambAuto=${ambAuto} review=${reviewCount}`,
  );
});

test("100..10000 event benchmark with 10% injected duplicates (never collapses to 0)", () => {
  for (const size of [100, 500, 1000, 5000, 10000]) {
    const dupCount = Math.floor(size * 0.1);
    const events = [];
    for (let i = 0; i < size - dupCount; i++) {
      events.push({
        id: `base-${i}`,
        name: `Summit ${i} AlphaX 2027`,
        link: `https://ev-${i}.example.org/`,
        organizer: `Org${i}`,
        start: "2027-02-01",
      });
    }
    for (let i = 0; i < dupCount; i++) {
      events.push({
        id: `dup-${i}`,
        name: `Summit ${i} Alpha-X 2027`,
        link: `https://ev-${i}.example.org/?utm_source=feed`,
        organizer: `Org${i}`,
        start: "2027-02-01",
      });
    }
    const t0 = performance.now();
    const res = findDuplicateCandidates(events);
    const ms = (performance.now() - t0).toFixed(1);
    assert.ok(
      res.matches.length >= dupCount,
      `Expected >= ${dupCount} duplicate candidates at size=${size}, got ${res.matches.length}`,
    );
    console.log(
      `BENCH_2B31 size=${size} injected=${dupCount} pairs=${res.pairsCompared} found=${res.matches.length} ms=${ms}`,
    );
  }
});

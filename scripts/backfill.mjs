// Dry-run resumable backfill script for HackRadar discovery verification.
// Never writes to production databases. Run locally: node --import tsx scripts/backfill.mjs
import { writeFile } from "node:fs/promises";
import {
  discoverUnstop,
  discoverDevfolio,
  discoverHackerEarth,
  discoverKnowAFest,
  discoverMLH,
  discoverHackIndia,
  discoverTechsnap,
  discoverEventNews,
  discoverHack2skill,
  discoverReskilll,
  discoverHackQuest,
} from "../app/discovery.ts";
import { starters } from "../app/catalog.ts";
import { canonical, duplicate, isTamilNaduEvent } from "../app/data.ts";

const now = new Date().toISOString().slice(0, 16);
const req = async (url, init) => {
  const r = await fetch(url, {
    method: init?.method || "GET",
    headers: { "User-Agent": "HackRadar/3.0", ...(init?.headers || {}) },
    ...(init?.body ? { body: init.body } : {}),
    redirect: "follow",
    signal: AbortSignal.timeout(9000),
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return await r.text();
};

const existingLinks = new Set(starters.map((s) => canonical(s.link)));
const discovered = [];
const providerStats = [];
const started = Date.now();

// Unstop: fetch first 5 pages (100 open hackathons) for dry-run backfill.
let unstopCursor = { page: 1, categoryIndex: 0 };
let unstopFetched = 0;
let unstopKept = 0;
let unstopTN = 0;
let unstopErr = null;
for (let batch = 0; batch < 2; batch++) {
  const res = await discoverUnstop(req, now, unstopCursor, { perPage: 25, maxPages: 3 });
  unstopFetched += res.fetchedCount;
  unstopKept += res.events.length;
  unstopTN += res.events.filter((e) => isTamilNaduEvent(e.hack)).length;
  if (res.error) unstopErr = res.error;
  unstopCursor = res.nextCursor;
  discovered.push(...res.events);
  if (res.events.length === 0) break;
}
providerStats.push({ provider: "unstop", fetched: unstopFetched, kept: unstopKept, tn: unstopTN, error: unstopErr, nextCursor: unstopCursor });

const runners = [
  ["devfolio", () => discoverDevfolio(req, now, { page: 1, offset: 0 }, { size: 40 })],
  ["hackerearth", () => discoverHackerEarth(req, now)],
  ["knowafest", () => discoverKnowAFest(req, now)],
  ["mlh", () => discoverMLH(req, now)],
  ["hackindia", () => discoverHackIndia(req, now)],
  ["techsnap", () => discoverTechsnap(req, now)],
  ["eventnews", () => discoverEventNews(req, now)],
  ["hack2skill", () => discoverHack2skill(req, now)],
  ["reskilll", () => discoverReskilll(req, now)],
  ["hackquest", () => discoverHackQuest(req, now)],
];

for (const [id, fn] of runners) {
  const res = await fn();
  const tn = res.events.filter((e) => isTamilNaduEvent(e.hack)).length;
  providerStats.push({ provider: id, fetched: res.fetchedCount, kept: res.events.length, tn, error: res.error || null });
  discovered.push(...res.events);
}

// Deduplicate & classify against existing 52-event starter catalog.
const seen = new Set();
const uniqueNewVerified = [];
const uniqueNewPartial = [];
const uniquePending = [];
let existingCount = 0;
let duplicateCount = 0;

for (const ev of discovered) {
  const key = canonical(ev.hack.link);
  if (seen.has(key)) { duplicateCount++; continue; }
  seen.add(key);
  if (existingLinks.has(key) || duplicate(starters, ev.hack)) {
    existingCount++;
    continue;
  }
  if (ev.trustLevel === "auto_publish") uniqueNewVerified.push(ev.hack);
  else if (ev.trustLevel === "partial_publish") uniqueNewPartial.push(ev.hack);
  else uniquePending.push(ev.hack);
}

const allUnique = [...uniqueNewVerified, ...uniqueNewPartial, ...uniquePending];
const mechnova = allUnique.find((e) => /mechnova/i.test(e.name)) || null;

const summary = {
  runAt: now,
  mode: "dry-run (no database writes)",
  durationMs: Date.now() - started,
  totalRawDiscovered: discovered.length,
  uniqueNewVerified: uniqueNewVerified.length,
  uniqueNewPartial: uniqueNewPartial.length,
  uniquePendingReview: uniquePending.length,
  totalUniqueNew: allUnique.length,
  existingMatched: existingCount,
  crossProviderDuplicates: duplicateCount,
  tamilNaduNew: allUnique.filter((e) => isTamilNaduEvent(e)).length,
  mechnovaFound: Boolean(mechnova),
  mechnova: mechnova
    ? {
        id: mechnova.id,
        name: mechnova.name,
        organizer: mechnova.organizer,
        city: mechnova.city,
        country: mechnova.country,
        mode: mechnova.mode,
        team: mechnova.team,
        fees: mechnova.fees,
        deadline: mechnova.deadline,
        time: mechnova.time,
        registration: mechnova.registration,
        verificationStatus: mechnova.verificationStatus,
        link: mechnova.link,
      }
    : null,
  providerStats,
  sampleEvents: [...uniqueNewVerified, ...uniqueNewPartial].slice(0, 120).map((e) => ({
    id: e.id,
    name: e.name,
    providerId: e.providerId,
    city: e.city,
    country: e.country,
    mode: e.mode,
    fees: e.fees,
    team: e.team,
    deadline: e.deadline,
    time: e.time,
    registration: e.registration,
    verificationStatus: e.verificationStatus,
    tamilNadu: isTamilNaduEvent(e),
    link: e.link,
  })),
};

await writeFile("VERIFIED_DISCOVERY_RESULTS.json", JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify({ ...summary, sampleEvents: `[${summary.sampleEvents.length} events written to VERIFIED_DISCOVERY_RESULTS.json]` }, null, 2));

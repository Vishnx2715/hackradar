import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMergeRecord,
  canonicalEventUrl,
  extractEdition,
  findDuplicateCandidates,
  mergePersonalMetadataLossless,
  normalizeEventName,
  resolveCanonicalId,
  reverseMerge,
  scoreMatch,
  seriesKey,
} from "../app/deduplication";
import {
  deriveLifecycles,
  deriveModeFromRounds,
  detectAnnouncement,
  detectDeadlineChange,
} from "../app/lifecycle";
import { calendarMilestones, googleCalendarMilestoneUrl } from "../app/calendar";
import { reconcileField } from "../app/conflicts";
import { initial } from "../app/data";

const now = "2026-12-24T00:00";

test("Scenarios A-F: Canonical identity, exact/cross-platform dupes, hard conflicts, editions, reused URLs, uncertain matches", () => {
  // A: Exact duplicate with tracking parameters
  assert.equal(
    canonicalEventUrl("https://www.hacksprint.dev/register?utm_source=x&fbclid=1#top"),
    canonicalEventUrl("https://hacksprint.dev/register/"),
  );
  const a1 = { id: "e1", name: "HackSprint 3.0", link: "https://hacksprint.dev/?utm_source=a", organizer: "KAHE", start: "2027-02-05", city: "Coimbatore", country: "India", mode: "Offline" };
  const a2 = { id: "e2", name: "Hack-Sprint 3.0", link: "https://hacksprint.dev/", organizer: "Karpagam Academy", start: "2027-02-05", city: "Coimbatore", country: "India", mode: "Offline" };
  const mA = scoreMatch(a1, a2, { verifiedAliases: { "karpagam academy": "KAHE" } });
  assert.equal(mA.decision, "EXACT_MATCH");
  assert.equal(mA.automaticMergeAllowed, true);

  // B: Different platform, same hackathon with verified cross-reference
  const b1 = { id: "b1", name: "KAHE HackSprint 3.0", organizer: "KAHE", link: "https://hacksprint-3.devfolio.co/overview", start: "2027-02-05", city: "Coimbatore", country: "India", mode: "Offline" };
  const b2 = { id: "b2", name: "HackSprint 3.0", organizer: "KAHE", source: "https://hacksprint-3.devfolio.co/overview", link: "https://kahe.edu.in/hacksprint", start: "2027-02-05", city: "Coimbatore", country: "India", mode: "Offline" };
  const mB = scoreMatch(b1, b2);
  assert.equal(mB.automaticMergeAllowed, true);
  assert.ok(mB.score >= 95);

  // C: Similar title, different colleges -> hard conflict, DISTINCT_EVENT
  const c1 = { id: "c1", name: "CodeFest 2027", organizer: "VIT", start: "2027-02-05", city: "Vellore", country: "India", mode: "Offline" };
  const c2 = { id: "c2", name: "CodeFest 2027", organizer: "SRM", start: "2027-02-05", city: "Chennai", country: "India", mode: "Offline" };
  const mC = scoreMatch(c1, c2);
  assert.equal(mC.hardConflict, true);
  assert.equal(mC.automaticMergeAllowed, false);
  assert.equal(mC.decision, "DISTINCT_EVENT");

  // D: Different editions (HackSprint 2.0 vs 3.0) -> separate identities, shared seriesKey
  assert.equal(extractEdition("HackSprint 2.0"), "2.0");
  assert.equal(extractEdition("HackSprint 3.0"), "3.0");
  assert.equal(seriesKey("HackSprint 2.0"), seriesKey("HackSprint 3.0"));
  const mD = scoreMatch(
    { id: "d1", name: "HackSprint 2.0", organizer: "KAHE", start: "2026-02-05" },
    { id: "d2", name: "HackSprint 3.0", organizer: "KAHE", start: "2027-02-05" },
  );
  assert.equal(mD.hardConflict, true);
  assert.equal(mD.automaticMergeAllowed, false);

  // E: Reused URL hosting 2026 and 2027 editions -> hard conflict on year
  const mE = scoreMatch(
    { id: "e26", name: "Annual Hack 2026", link: "https://annualhack.org/", start: "2026-03-01" },
    { id: "e27", name: "Annual Hack 2027", link: "https://annualhack.org/", start: "2027-03-01" },
  );
  assert.equal(mE.hardConflict, true);
  assert.equal(mE.automaticMergeAllowed, false);

  // F: Uncertain duplicate (no organizer, no matching URL) -> no automatic merge
  const mF = scoreMatch(
    { id: "f1", name: "AI Build Weekend", start: "2027-02-10", city: "Chennai", country: "India", mode: "Offline" },
    { id: "f2", name: "AI Build Weekend", start: "2027-02-10", city: "Chennai", country: "India", mode: "Offline" },
  );
  assert.equal(mF.automaticMergeAllowed, false);
});

test("Scenarios G-M & N: Deadlines, lifecycles, postponement/cancellation guards, multi-round hybrid", () => {
  // G: Deadline extension
  const ext = detectDeadlineChange({
    eventId: "ev1",
    field: "deadline",
    prevDate: "2026-12-28",
    prevTime: "23:59",
    nextDate: "2027-01-03",
    nextTime: "23:59",
    detectedAt: now,
  });
  assert.equal(ext?.changeType, "DEADLINE_EXTENDED");
  assert.equal(ext?.priority, "HIGH");

  // H: Shortened deadline
  const shr = detectDeadlineChange({
    eventId: "ev1",
    field: "deadline",
    prevDate: "2027-01-03",
    prevTime: "23:59",
    nextDate: "2026-12-27",
    nextTime: "18:00",
    detectedAt: now,
  });
  assert.equal(shr?.changeType, "DEADLINE_SHORTENED");
  assert.equal(shr?.priority, "CRITICAL");

  // I: Submission deadline only -> registration lifecycle stays UNKNOWN
  const lcI = deriveLifecycles(
    {
      registration: "Unknown",
      opens: "",
      deadline: "",
      time: "",
      submission: "2027-01-10",
      submissionTime: "18:00",
      start: "2027-01-05",
      end: "2027-01-10",
    },
    now,
  );
  assert.equal(lcI.registration, "UNKNOWN");
  assert.equal(lcI.submission, "OPEN");

  // J, K, L: Announcements + negative-statement guard ("has not been cancelled")
  assert.equal(detectAnnouncement("The event has not been cancelled."), null);
  assert.equal(detectAnnouncement("Hackathon has been postponed."), "POSTPONED");
  assert.equal(detectAnnouncement("Event is cancelled."), "CANCELLED");
  assert.equal(detectAnnouncement("Registrations have reopened!"), "REOPENED");
  assert.equal(detectAnnouncement("Registration is suspended."), "SUSPENDED");

  const lcPost = deriveLifecycles(initial.events[0], now, { postponed: true });
  assert.equal(lcPost.competition, "POSTPONED");
  const lcCanc = deriveLifecycles(initial.events[0], now, { cancelled: true });
  assert.equal(lcCanc.competition, "CANCELLED");
  assert.equal(lcCanc.registration, "SUSPENDED");

  // N: Multi-round competition derives Hybrid only when verified rounds span Online + Offline
  const hybrid = deriveModeFromRounds([
    { roundId: "r1", eventId: "e1", roundName: "Ideation", roundType: "ideation", mode: "Online", verificationStatus: "VERIFIED" },
    { roundId: "r2", eventId: "e1", roundName: "Grand Finale", roundType: "finale", mode: "Offline", verificationStatus: "VERIFIED" },
  ]);
  assert.equal(hybrid, "Hybrid");
});

test("Scenarios O, P, Q, V: Lossless personal metadata, reversible merge & alias cycle protection", () => {
  // O & V: Conflicting personal categories & notes preserved losslessly
  const merged = mergePersonalMetadataLossless(
    { saved: true, category: "Interested", notes: "Discuss with team" },
    { saved: true, category: "Registered", notes: "Registration completed" },
  );
  assert.equal(merged.saved, true);
  assert.equal(merged.hasCategoryConflict, true);
  assert.deepEqual(merged.preservedCategories, ["Interested", "Registered"]);
  assert.ok(merged.notes.includes("Discuss with team"));
  assert.ok(merged.notes.includes("Registration completed"));

  // Q: Reversible merge prevents immediate automatic re-merge
  const ev = scoreMatch(
    { id: "origA", name: "HackX 2027", link: "https://hackx.dev", organizer: "OrgX", start: "2027-02-01" },
    { id: "origB", name: "HackX 2027", link: "https://hackx.dev", organizer: "OrgX", start: "2027-02-01" },
  );
  const rec = buildMergeRecord({
    canonicalEventId: "origA",
    mergedEventIds: ["origB"],
    sourceUrls: ["https://hackx.dev"],
    method: "automatic",
    evaluation: ev,
    now,
  });
  const aliases = { origB: "origA" };
  assert.equal(resolveCanonicalId("origB", aliases), "origA");
  const undone = reverseMerge(rec, aliases, new Set(), now);
  assert.equal(undone.record.reversed, true);
  assert.equal(resolveCanonicalId("origB", undone.aliases), "origB");
  const blocked = scoreMatch(
    { id: "origA", name: "HackX 2027", link: "https://hackx.dev" },
    { id: "origB", name: "HackX 2027", link: "https://hackx.dev" },
    { blockedPairs: undone.blockedPairs },
  );
  assert.equal(blocked.automaticMergeAllowed, false);

  // Cycle-safe alias resolution
  assert.equal(resolveCanonicalId("x", { x: "y", y: "z", z: "x" }), "x");
});

test("Scenarios T, U, W, X: Calendar milestones, Unicode Tamil preservation, stale same-source protection", () => {
  // Tamil Unicode preserved
  assert.ok(normalizeEventName("தமிழ் ஹேக்கத்தான் 2027").includes("தமிழ்"));

  // T: Independent calendar milestones with stable UIDs & date-only allDay handling
  const e = { ...initial.events[0], deadline: "2027-01-10", time: "", submission: "2027-01-20", submissionTime: "18:00" };
  const ms = calendarMilestones(e);
  const reg = ms.find((m) => m.kind === "registration_deadline");
  const sub = ms.find((m) => m.kind === "submission_deadline");
  assert.ok(reg && reg.allDay === true);
  assert.ok(sub && sub.allDay === false);
  assert.ok(googleCalendarMilestoneUrl(e, reg).startsWith("https://calendar.google.com/calendar/render?"));

  // W: Stale same-source response returning an EARLIER deadline does NOT overwrite newer extension
  const staleCheck = reconcileField({
    eventId: "evW",
    field: "deadline",
    existing: {
      value: "2027-01-15",
      verificationStatus: "VERIFIED",
      sourceUrl: "https://org.example.org",
      sourceType: "OFFICIAL_ORGANIZER",
      freshnessStatus: "FRESH",
    },
    candidateValue: "2027-01-10",
    sourceUrl: "https://org.example.org",
    sourceAuthority: "OFFICIAL_ORGANIZER",
    observedAt: now,
    method: "official-page-parse",
  });
  assert.equal(staleCheck.accepted, false);
  assert.equal(staleCheck.nextField.verificationStatus, "CONFLICTING");
  assert.equal(staleCheck.nextField.value, "2027-01-15");
});

test("Duplicate detection quality metrics & 100..10000 event benchmarks", () => {
  const labeled = [
    {
      label: true,
      a: { id: "p1a", name: "HackSprint 3.0", link: "https://hs3.org/?utm_source=ig", organizer: "KAHE", start: "2027-02-05" },
      b: { id: "p1b", name: "Hack-Sprint 3.0", link: "https://hs3.org/", organizer: "KAHE", start: "2027-02-05" },
    },
    {
      label: true,
      a: { id: "p2a", name: "Tamil Nadu Civic Hack 2027", link: "https://civic.tn.gov/hack", organizer: "TN", start: "2027-03-01", city: "Chennai" },
      b: { id: "p2b", name: "Tamil Nadu Civic Hack 2027", source: "https://civic.tn.gov/hack", link: "https://devfolio.co/civic", organizer: "TN", start: "2027-03-01", city: "Chennai" },
    },
    {
      label: false,
      a: { id: "n1a", name: "CodeFest 2027", organizer: "VIT", start: "2027-02-05", city: "Vellore" },
      b: { id: "n1b", name: "CodeFest 2027", organizer: "SRM", start: "2027-02-05", city: "Chennai" },
    },
    {
      label: false,
      a: { id: "n2a", name: "HackSprint 2.0", organizer: "KAHE", start: "2026-02-05" },
      b: { id: "n2b", name: "HackSprint 3.0", organizer: "KAHE", start: "2027-02-05" },
    },
    {
      label: false,
      a: { id: "n3a", name: "Annual Hack 2026", link: "https://ah.org/", start: "2026-03-01" },
      b: { id: "n3b", name: "Annual Hack 2027", link: "https://ah.org/", start: "2027-03-01" },
    },
  ];
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const row of labeled) {
    const pred = scoreMatch(row.a, row.b).automaticMergeAllowed;
    if (row.label && pred) tp++;
    else if (!row.label && pred) fp++;
    else if (!row.label && !pred) tn++;
    else fn++;
  }
  assert.equal(fp, 0, "Expected zero incorrect automatic merges");
  // Phase 02B.3.1: p2a/p2b omits edition, country and mode, so without artificial
  // missing-edition score inflation it rightly stays below 95 (POSSIBLE_DUPLICATE review)
  // while the exact-URL duplicate p1a/p1b auto-merges safely.
  assert.equal(tp, 1);
  console.log(`DEDUPE_QUALITY tp=${tp} fp=${fp} tn=${tn} fn=${fn}`);

  for (const size of [100, 500, 1000, 5000, 10000]) {
    const synthetic = Array.from({ length: size }, (_, i) => ({
      id: `syn-${i}`,
      name: `Summit ${i} Alpha${i % 2 === 0 ? "X" : "Y"} 2027`,
      link: `https://ev-${i}.example.org/`,
      organizer: `Org${i}`,
      start: "2027-02-01",
    }));
    const t0 = performance.now();
    const res = findDuplicateCandidates(synthetic);
    const ms = (performance.now() - t0).toFixed(1);
    console.log(`DEDUPE_BENCH size=${size} pairs=${res.pairsCompared} ms=${ms}`);
  }
});

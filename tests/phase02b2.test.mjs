import test from "node:test";
import assert from "node:assert/strict";
import {
  addEvidence,
  classifyFee,
  classifyLinkState,
  classifyPrize,
  createEvidence,
  deriveEventStatus,
  equivalentValues,
  isDateOnly,
  isValidCalendarDate,
  legacyVerificationRecord,
  validateEventIdentity,
  validateSchedule,
} from "../app/verification";
import { appendHistory, reconcileField } from "../app/conflicts";
import { applyReview } from "../app/review";
import { emptyCache } from "../app/feed";
import { initial } from "../app/data";

const now = "2026-12-23T18:00";

test("Scenario A: Missing registration fee remains Unknown (never Free)", () => {
  assert.equal(classifyFee(""), "Unknown");
  assert.equal(classifyFee("   "), "Unknown");
  assert.equal(classifyFee("TBD"), "Unknown");
  assert.equal(classifyFee("Free"), "Free");
  assert.equal(classifyFee("₹500 per team"), "Per-team fee");
  assert.equal(classifyFee("₹200 per person"), "Per-person fee");
  assert.equal(classifyFee("₹1000 refundable deposit"), "Refundable deposit");
});

test("Scenario B: Partial verification updates only verified fields & preserves others", () => {
  const rec = legacyVerificationRecord(initial.events[0], now);
  const oldVenue = rec.fields.venue;
  const deadlineRes = reconcileField({
    eventId: initial.events[0].id,
    field: "deadline",
    existing: rec.fields.deadline,
    candidateValue: "2027-01-10",
    sourceUrl: "https://official.example.org/rules",
    sourceAuthority: "OFFICIAL_ORGANIZER",
    observedAt: now,
    method: "official-page-parse",
    explicitSupersede: true,
  });
  rec.fields.deadline = deadlineRes.nextField;
  assert.equal(rec.fields.deadline.verificationStatus, "VERIFIED");
  assert.equal(rec.fields.deadline.verifiedAt, now);
  assert.deepEqual(rec.fields.venue, oldVenue);
});

test("Scenario C: Conflicting deadlines from equal-authority sources -> CONFLICTING", () => {
  const existing = {
    value: "2027-01-10",
    verificationStatus: "VERIFIED",
    sourceUrl: "https://a.example.org",
    sourceType: "OFFICIAL_ORGANIZER",
    checkedAt: "2026-12-20T10:00",
    verifiedAt: "2026-12-20T10:00",
    freshnessStatus: "FRESH",
  };
  const res = reconcileField({
    eventId: "ev1",
    field: "deadline",
    existing,
    candidateValue: "2027-01-15",
    sourceUrl: "https://b.example.org",
    sourceAuthority: "OFFICIAL_ORGANIZER",
    observedAt: now,
    method: "official-page-parse",
  });
  assert.equal(res.accepted, false);
  assert.equal(res.nextField.verificationStatus, "CONFLICTING");
  assert.equal(res.conflict?.status, "UNRESOLVED");
  assert.equal(
    deriveEventStatus({
      fields: { deadline: res.nextField },
      conflicts: [res.conflict],
      availability: "AVAILABLE",
    }),
    "CONFLICTING",
  );
});

test("Scenario D: Official deadline extension accepted with old value preserved in history", () => {
  const existing = {
    value: "2027-01-10",
    verificationStatus: "VERIFIED",
    sourceUrl: "https://org.example.org",
    sourceType: "OFFICIAL_ORGANIZER",
    checkedAt: "2026-12-20T10:00",
    verifiedAt: "2026-12-20T10:00",
    freshnessStatus: "FRESH",
  };
  const res = reconcileField({
    eventId: "ev1",
    field: "deadline",
    existing,
    candidateValue: "2027-01-20",
    sourceUrl: "https://org.example.org/extension",
    sourceAuthority: "OFFICIAL_ORGANIZER",
    observedAt: now,
    method: "official-announcement",
    explicitSupersede: true,
  });
  assert.equal(res.accepted, true);
  assert.equal(res.nextField.value, "2027-01-20");
  assert.equal(res.historyEntry?.previousValue, "2027-01-10");
  assert.equal(res.historyEntry?.newValue, "2027-01-20");
});

test("Scenario E: Temporary missing extraction preserves trusted value & timestamp", () => {
  const existing = {
    value: "2027-01-10",
    verificationStatus: "VERIFIED",
    sourceUrl: "https://org.example.org",
    sourceType: "OFFICIAL_ORGANIZER",
    checkedAt: "2026-12-20T10:00",
    verifiedAt: "2026-12-20T10:00",
    lastSuccessfulVerificationAt: "2026-12-20T10:00",
    freshnessStatus: "FRESH",
  };
  const res = reconcileField({
    eventId: "ev1",
    field: "deadline",
    existing,
    candidateValue: "",
    sourceUrl: "https://org.example.org",
    sourceAuthority: "OFFICIAL_ORGANIZER",
    observedAt: now,
    method: "official-page-parse",
  });
  assert.equal(res.accepted, false);
  assert.equal(res.nextField.value, "2027-01-10");
  assert.equal(res.nextField.verifiedAt, "2026-12-20T10:00");
  assert.equal(res.nextField.freshnessStatus, "STALE");
});

test("Scenario F: Date-only / submission-only deadlines never invent registration time", () => {
  assert.equal(isDateOnly("2027-01-10", ""), true);
  assert.equal(isDateOnly("2027-01-10", "17:00"), false);
  assert.equal(isValidCalendarDate("2026-02-29"), false); // non-leap year
  assert.equal(isValidCalendarDate("2028-02-29"), true); // leap year
  assert.equal(
    validateSchedule({ start: "2026-12-30", end: "2027-01-02" }).valid,
    true,
  );
  assert.equal(
    validateSchedule({ start: "2027-01-05", end: "2027-01-02" }).valid,
    false,
  );
});

test("Scenario G: Annual event identity rejects previous-year edition", () => {
  const res = validateEventIdentity(
    { name: "HackSprint 2027", start: "2027-02-05" },
    { name: "HackSprint 2026", start: "2026-02-06" },
  );
  assert.equal(res.match, false);
  assert.ok(res.reason.includes("mismatch"));
});

test("Scenario H: Restricted / login-required registration page is not classified BROKEN", () => {
  assert.equal(classifyLinkState("https://example.org/register", 403), "RESTRICTED");
  assert.equal(classifyLinkState("https://example.org/register", 401), "RESTRICTED");
  assert.equal(
    classifyLinkState("https://example.org/register", 200, "Please log in to apply"),
    "RESTRICTED",
  );
  assert.equal(classifyLinkState("https://example.org/register", 503), "TEMPORARILY_UNAVAILABLE");
  assert.equal(
    classifyLinkState("https://example.org/register", 200, "Registrations are closed"),
    "CLOSED",
  );
  assert.equal(classifyLinkState("https://example.org/register", 404), "BROKEN");
});

test("Scenario I: Repeated identical verification deduplicates evidence & history", () => {
  const e1 = createEvidence({
    sourceId: "devpost:verify",
    sourceUrl: "https://test.devpost.com/",
    sourceAuthority: "AUTHORIZED_REGISTRATION_PLATFORM",
    observedAt: "2026-12-22T10:00",
    verifiedAt: "2026-12-22T10:00",
    method: "html-parse",
    fields: ["deadline"],
    normalizedValues: { deadline: "2027-01-10" },
  });
  const e2 = createEvidence({
    sourceId: "devpost:verify",
    sourceUrl: "https://test.devpost.com/",
    sourceAuthority: "AUTHORIZED_REGISTRATION_PLATFORM",
    observedAt: "2026-12-23T10:00",
    verifiedAt: "2026-12-23T10:00",
    method: "html-parse",
    fields: ["deadline"],
    normalizedValues: { deadline: "2027-01-10" },
  });
  const list = addEvidence(addEvidence([], e1), e2);
  assert.equal(list.length, 1);
  assert.equal(list[0].observedAt, "2026-12-23T10:00");

  const entry = {
    eventId: "ev1",
    field: "deadline",
    previousValue: "2027-01-10",
    newValue: "2027-01-15",
    method: "html-parse",
    at: now,
    reason: "Update",
  };
  const h = appendHistory(appendHistory([], entry), { ...entry, at: "2026-12-23T19:00" });
  assert.equal(h.length, 1);
});

test("Scenario J & N: Reviewer correction protected against weaker directory evidence & records evidence", () => {
  const starter = initial.events[0];
  const reviewed = applyReview(
    emptyCache,
    {
      id: starter.id,
      link: starter.link,
      confirmedOnOfficialPage: true,
      fields: { deadline: "2026-12-30", time: "18:00" },
    },
    now,
  );
  assert.ok(reviewed);
  const vr = reviewed.verification?.[starter.id];
  assert.ok(vr);
  assert.equal(vr.legacy, false);
  assert.equal(vr.fields.deadline.sourceType, "MANUAL_REVIEW");
  assert.ok(vr.evidence.length > 0);
  assert.ok((reviewed.history || []).length > 0);

  // Subsequent weaker DISCOVERY_DIRECTORY update cannot overwrite reviewer correction
  const weaker = reconcileField({
    eventId: starter.id,
    field: "deadline",
    existing: vr.fields.deadline,
    candidateValue: "2026-12-20",
    sourceUrl: "https://directory.example.org",
    sourceAuthority: "DISCOVERY_DIRECTORY",
    observedAt: "2026-12-24T10:00",
    method: "directory-scan",
  });
  assert.equal(weaker.accepted, false);
  assert.equal(weaker.nextField.value, "2026-12-30");
  assert.equal(weaker.conflict?.status, "IGNORED");
});

test("Scenario K: Equivalent normalized values (currency, team size, timezones) produce no false conflict", () => {
  assert.equal(equivalentValues("prizes", "₹1,00,000", "INR 100000"), true);
  assert.equal(
    equivalentValues("team", "2–4 members", "Two to four participants"),
    true,
  );
  assert.equal(
    equivalentValues(
      "timestamp",
      "2026-12-26T17:00:00-05:00",
      "2026-12-27T03:30:00+05:30",
    ),
    true,
  );
});

test("Scenario L: Mixed prize structure preserved without misrepresenting credits as cash", () => {
  const mixed = classifyPrize("₹50,000 cash + $5,000 AWS cloud credits");
  assert.equal(mixed.kind, "Mixed");
  assert.equal(mixed.original, "₹50,000 cash + $5,000 AWS cloud credits");
  assert.equal(classifyPrize("$10,000 cloud credits").kind, "Credits/Benefits");
  assert.equal(classifyPrize("₹1,00,000 cash").kind, "Cash");
  assert.equal(classifyPrize("").kind, "Unspecified");
});

test("Scenario M: Legacy verified:true records without evidence stay PARTIALLY_VERIFIED", () => {
  const rec = legacyVerificationRecord(
    { ...initial.events[0], verified: true, checked: "2026-12-18" },
    now,
  );
  assert.equal(rec.legacy, true);
  assert.equal(rec.eventStatus, "PARTIALLY_VERIFIED");
  assert.equal(deriveEventStatus(rec), "PARTIALLY_VERIFIED");
  assert.equal(rec.fields.name.checkedAt, "2026-12-18");
  assert.equal(rec.evidence.length, 0);
});

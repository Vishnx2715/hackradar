import test from "node:test";
import assert from "node:assert/strict";
import {
  canonical,
  confirmed,
  initial,
  status,
  hasDuplicate,
} from "../app/data";
import { upgrade, mergeFeed } from "../app/catalog";
import { collect, emptyCache } from "../app/feed";
import {
  devfolio,
  devpost,
  organizer,
  candidate,
  period,
  cutoff,
} from "../app/providers";
import fixture from "./devpost.json";
const now = "2026-12-18T19:11";
const listing = {
  ...fixture[6],
  url: "https://student-build.devpost.com/",
  title: "Student Build",
  id: 99012,
};
const html =
  "<h1>Student Build</h1> Deadline: Dec 26, 2026 @ 5:00pm EST <a>Join hackathon</a> <h3>Who can participate</h3> Ages 13+ only Students only All countries/territories, excluding standard exceptions View full rules Online | Public";
test("Only verified starter listings and a blank identity", () => {
  const b = upgrade(initial);
  assert.ok(b.events.every(confirmed));
  assert.ok(!b.members.length && !b.projects.length && !b.profile.name);
  assert.ok(
    b.events.some(
      (e) =>
        e.name === "GenHacks" && !e.deadline && e.submission === "2026-12-27",
    ),
  );
  assert.equal(
    b.events.find((e) => e.name === "Inceptrix 3.0")?.mode,
    "Hybrid",
  );
  assert.ok(!b.events.some((e) => e.name === "Code for Humanity"));
});
test("Reject incomplete, misleading, private and expired feeds", async () => {
  for (const x of [
    { invite_only: true },
    { url: "https://xyz.devpost.com.evil.test/" },
    { url: "https://devpost.com@evil.test/" },
    { open_state: "closed" },
    { submission_period_dates: "Dec 99 - Feb 28, 2027" },
  ])
    assert.equal(candidate({ ...listing, ...x }), undefined);
  const c = candidate(listing)!;
  assert.ok(c);
  for (const t of [
    "",
    html.replace("Student Build", "Another"),
    html.replace("Join hackathon", ""),
    html.replace("Public", "Private"),
    html.replace("EST", "GXT"),
    html.replace("26", "21"),
    html + " Hybrid mode",
  ])
    assert.equal(devpost(c, t, true), undefined);
  assert.equal(period("Jan 04 - 05, 2027")?.start, "2027-01-04");
  assert.equal(
    cutoff("Deadline: Jan 31, 2027 @ 5:00pm IST")?.submissionTime,
    "17:00",
  );
  const cache = await collect(emptyCache, "2027-01-03T08:00", async (url) =>
    url.includes("/api/") ? JSON.stringify({ hackathons: [listing] }) : html,
  );
  assert.equal(cache.events.length, 0);
});
test("Poll, deduplicate, change a cutoff, preserve private state, remember deletion and survive outages", async () => {
  const reader = (text: string) => async (url: string) => {
    if (url.includes("/api/"))
      return JSON.stringify({ hackathons: [listing, listing] });
    if (url === listing.url) return text;
    throw Error();
  };
  const first = await collect(emptyCache, now, reader(html), {
    nowMs: Date.parse(now + ":00+05:30"),
  });
  assert.equal(first.report.added, 1);
  let b = mergeFeed(upgrade(initial), first.events);
  assert.ok(!hasDuplicate(b.events));
  const e = b.events[0];
  assert.equal(e.name, "Student Build");
  assert.equal(e.submissionTime, "03:30");
  assert.equal(e.deadline, "");
  e.notes = "Do not replace";
  e.saved = true;
  e.category = "Apply";
  const second = await collect(
    first,
    "2026-12-19T12:00",
    reader(html.replace("Dec 26", "Dec 28")),
    { nowMs: Date.parse("2026-12-19T12:00:00+05:30") },
  );
  b = mergeFeed(b, second.events);
  assert.equal(b.events[0].submission, "2026-12-29");
  assert.equal(b.events[0].category, "Apply");
  assert.equal(b.events[0].notes, "Do not replace");
  assert.equal(b.events[0].saved, true);
  assert.equal(second.report.added, 0);
  assert.ok(second.report.log[0].detail.includes("2026-12-29"));
  b.muted.push(canonical(e.link));
  b.events.shift();
  assert.equal(mergeFeed(b, second.events).events.length, b.events.length);
  const failed = await collect(second, "2026-12-20T12:00", async () => {
    throw Error();
  });
  assert.equal(failed.report.verified, 0);
  assert.equal(failed.report.success, second.report.success);
  assert.deepEqual(failed.events, second.events);
});
test("Devfolio only accepts complete, ordered IST schedules. Registration closes automatically", () => {
  const body =
    "08 Nov 2026 (Sun) 07:45 AM Registrations begin 29 Dec 2026 (Tue) 11:59 PM Registrations end 05 Feb 2027 (Fri) 08:00 AM Hackathon starts 06 Feb 2027 (Sat) 08:00 PM Hackathon ends Kolkata (+05:30 UTC)";
  const e = devfolio(initial.events[0], body, now)!;
  assert.equal(e.deadline, "2026-12-29");
  assert.equal(status(e, "2026-12-30T00:00"), "Closed");
  assert.equal(devfolio(e, body.replace("Kolkata", "London"), now), undefined);
  assert.equal(devfolio(e, body.replace("06 Feb", "04 Feb"), now), undefined);
  assert.equal(
    organizer(
      initial.events[2],
      "Makeathon 2027 Registrations for Makeathon 2027 are now open and close on 28 December 2026.",
      now,
    )?.deadline,
    "2026-12-28",
  );
});
import { registrationRules, safePost } from "../app/providers";
test("Registration follows dated rules, conflicting imported records stay outside Events", () => {
  const original = upgrade(initial).events.find(
    (x) => x.id === "devpost-31572",
  )!;
  const next = registrationRules(
    original,
    original.name +
      " Registration Period: Tuesday, October 27, 2026 (9:00 am Pacific Time) – Tuesday, December 29, 2026 (12:00 pm Pacific Time)",
  );
  assert.equal(next?.deadline, "2026-12-30");
  assert.equal(next?.time, "01:30");
  assert.equal(registrationRules(original, html), undefined);
  assert.equal(safePost("https://ryzehacks.devpost.com/"), false);
  const b = upgrade({
    ...initial,
    catalog: 2,
    events: [
      ...initial.events,
      {
        ...original,
        verified: false,
        saved: true,
        category: "Go",
        notes: "Personal edits",
      },
      {
        ...original,
        verified: false,
        id: "older",
        name: "Other",
        link: "https://other.devpost.com/",
      },
    ],
  });
  assert.equal(
    b.events.find((x) => x.id === original.id)?.notes,
    "Personal edits",
  );
  assert.equal(
    b.events.filter(confirmed).some((x) => x.id === "older"),
    false,
  );
  assert.ok(b.events.find((x) => x.id === original.id)?.verified);
  assert.deepEqual(upgrade(b), b);
});
test("Migrate the older organizer URL of the Patiala event to the confirmed Devfolio listing", () => {
  const b = upgrade({
    ...initial,
    catalog: 2,
    events: [
      ...initial.events,
      {
        ...initial.events[0],
        id: "mlh-21",
        name: "Makeathon 9.0",
        verified: false,
        link: "https://makeathon9.mlsctiet.com/",
        notes: "Listed in the MLH 2027 season schedule.",
      },
    ],
  });
  const e = b.events.find((e) => e.id === "mlh-21")!;
  assert.equal(e.link, "https://makeathon-9.devfolio.co/overview");
  assert.ok(confirmed(e));
  assert.ok(!e.personal);
});
import { applyReview } from "../app/review";
test("Official review can only update a known page and never touches private data", () => {
  const event = candidate(listing)!;
  const cache = { ...emptyCache, pending: [event] };
  const fields = {
    mode: event.mode,
    registration: "Open",
    eligibility: "Students 13+",
    start: event.start,
    end: event.end,
    themes: event.themes,
    submission: "2026-12-27",
    submissionTime: "03:30",
  };
  const rec = {
    id: event.id,
    link: event.link,
    confirmedOnOfficialPage: true,
    fields,
  };
  assert.equal(
    applyReview(cache, { ...rec, link: "https://example.com" }, now),
    undefined,
  );
  assert.equal(
    applyReview(
      cache,
      { ...rec, fields: { ...fields, notes: "Overwrite" } },
      now,
    ),
    undefined,
  );
  assert.equal(applyReview(cache, { ...rec, fields: {} }, now), undefined);
  assert.equal(
    applyReview(cache, { ...rec, confirmedOnOfficialPage: false }, now),
    undefined,
  );
  const next = applyReview(cache, rec, now)!;
  assert.equal(next.pending?.length, 0);
  assert.equal(next.events[0].verified, true);
  assert.equal(applyReview(next, rec, now)?.events.length, 1);
});

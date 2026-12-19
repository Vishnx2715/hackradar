import { test } from "node:test";
import assert from "node:assert/strict";
import {
  schema,
  initial,
  blank,
  duplicate,
  status,
  invalid,
  days,
} from "../app/data.ts";
test("starter board and references are consistent", () => {
  schema.parse(initial);
  for (const event of initial.events) {
    assert.equal(duplicate(initial.events, event), undefined);
    assert.equal(invalid(event), "");
    assert.equal(status(event, "2026-12-18T19:00"), "Open");
  }
  assert.equal(
    initial.events.filter((e) => days(e.deadline, "2026-12-18") <= 7).length,
    1,
  );
  assert.ok(
    initial.projects.every((p) =>
      initial.events.some((e) => e.id === p.eventId),
    ),
  );
});
test("duplicate handling tolerates URL tracking parameters, case, and punctuation", () => {
  const e = initial.events[0];
  assert.equal(duplicate([e], { ...blank, name: "HACK Sprint-3.0" }), e);
  assert.equal(
    duplicate([e], {
      ...blank,
      name: "Different name",
      link: e.link + "?utm_source=club",
    }),
    e,
  );
  assert.equal(
    duplicate([e], { ...blank, name: e.name, start: "2028-01-10" }),
    undefined,
  );
});
test("IST boundaries, missing fields and closed overrides", () => {
  const e = {
    ...blank,
    opens: "2026-12-22",
    deadline: "2026-12-30",
    time: "12:00",
  };
  assert.equal(status(e, "2026-12-21T23:59"), "Upcoming");
  assert.equal(status(e, "2026-12-22T00:00"), "Open");
  assert.equal(status(e, "2026-12-30T12:01"), "Closed");
  assert.equal(
    status({ ...e, registration: "Closed" }, "2026-12-26T12:00"),
    "Closed",
  );
  assert.equal(status(blank, "2026-12-21T23:59"), "Unknown");
});
test("reject unsafe links and inconsistent dates", () => {
  const e = initial.events[0];
  assert.ok(invalid({ ...e, link: "" }));
  assert.ok(invalid({ ...e, start: e.end, end: e.start }));
  assert.equal(
    schema.safeParse({
      ...initial,
      events: [{ ...e, link: "javascript:void(0)" }],
    }).success,
    false,
  );
});
import { region, limits, hostCountries } from "../app/data.ts";
test("Region and mode support multi-country entries", () => {
  const e = {
    ...blank,
    mode: "Hybrid",
    country: "United Kingdom",
    otherCountries: "India, Canada, India",
  };
  assert.deepEqual(hostCountries(e), ["United Kingdom", "India", "Canada"]);
  assert.equal(region(e, "India"), true);
  assert.equal(region(e, "International"), true);
  assert.equal(region({ ...blank, country: "Global" }, "International"), true);
  assert.equal(region({ ...blank, country: "India" }, "International"), false);
  assert.equal(region(blank, "International"), false);
});
test("Team size limits support solo, ranges and unknown rules", () => {
  assert.deepEqual(limits("2–5"), [2, 5]);
  assert.deepEqual(limits("Solo"), [1, 1]);
  assert.deepEqual(limits("Up to 4"), [1, 4]);
  assert.deepEqual(limits("4 to 6 members"), [4, 6]);
  assert.equal(limits(""), null);
});
test("Legacy boards parse safely, preserving 15 members and project-specific rosters", () => {
  const team = Array.from({ length: 15 }, (_, i) => ({
    role: "",
    college: "",
    email: "",
    id: String(i),
    name: "Student " + (i + 1),
  }));
  const old = {
    ...initial,
    members: team,
    projects: initial.events.slice(0, 2).map((e, i) => ({
      eventId: e.id,
      title: "Pilot",
      idea: "",
      due: "",
      status: "Planning",
      notes: "",
      tasks: [],
      members: [team[i]],
    })),
    events: initial.events.map((e) =>
      Object.fromEntries(
        Object.entries(e).filter(
          ([k]) =>
            ![
              "country",
              "mode",
              "otherCountries",
              "submission",
              "submissionTime",
              "category",
              "source",
            ].includes(k),
        ),
      ),
    ),
  };
  const parsed = schema.parse(old);
  assert.equal(parsed.members.length, 15);
  assert.equal(parsed.events[0].mode, "Unknown");
  assert.equal(parsed.projects[0].members.length, 1);
  assert.deepEqual(parsed.projects, old.projects);
  parsed.members[0].name = "Updated";
  assert.equal(parsed.projects[0].members[0].name, "Student 1");
  assert.equal(parsed.projects[1].members[0].name, "Student 2");
});
test("Do not close a global listing early when the IST deadline falls the next day", () => {
  const e = {
    ...blank,
    end: "2027-01-25",
    deadline: "2027-01-26",
    time: "06:30",
    registration: "Open",
  };
  assert.equal(status(e, "2027-01-26T02:00"), "Open");
  assert.equal(status(e, "2027-01-26T06:31"), "Closed");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { upgrade } from "../app/catalog";
import {
  initial,
  schema,
  duplicate,
  invalid,
  region,
  hasDuplicate,
} from "../app/data";

test("The full catalog is valid and has every requested mode in both groups", () => {
  const b = upgrade(initial);
  assert.equal(b.events.length, 52);
  schema.parse(b);
  assert.equal(hasDuplicate(b.events), false);
  assert.equal(
    hasDuplicate([...b.events, { ...b.events[0], id: "repeat" }]),
    true,
  );
  for (const e of b.events) {
    assert.equal(invalid(e), "", e.name);
    assert.equal(duplicate(b.events, e), undefined, e.name);
  }
  for (const scope of ["India", "International"]) {
    for (const mode of ["Online", "Offline", "Hybrid"]) {
      const matches = b.events.filter(
        (e) => region(e, scope) && e.mode === mode,
      );
      console.log(scope, mode, matches.length);
      assert.ok(matches.length > 0);
    }
  }
});
test("One-time upgrade respects customized records, prior removals and personal projects", () => {
  const old = structuredClone(initial);
  old.events = old.events.filter((e) => e.id !== "make");
  old.events[0].saved = true;
  old.events[0].notes = "Team note";
  old.projects = [
    {
      eventId: "sprint",
      idea: "Our idea",
      title: "Pilot",
      due: "",
      status: "Planning",
      notes: "",
      members: [],
      tasks: [],
    },
  ];
  const b = upgrade(old);
  assert.equal(b.events[0].saved, true);
  assert.equal(b.events[0].notes, "Team note");
  assert.equal(b.projects[0].idea, "Our idea");
  assert.equal(
    b.events.some((e) => e.id === "make"),
    false,
  );
  b.events.pop();
  assert.deepEqual(upgrade(b), b);
});

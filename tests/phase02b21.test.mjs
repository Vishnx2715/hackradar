import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
import { collect, emptyCache } from "../app/feed";
import { applyReview } from "../app/review";
import { writeCache, readCache } from "../app/sync";
import fixture from "./devpost.json";

const origin = "https://app.example.test";
const password = "Aa1" + randomUUID();
const listing = {
  ...fixture[6],
  url: "https://student-build.devpost.com/",
  title: "Student Build",
  id: 99012,
};
const html1 =
  "<h1>Student Build</h1> Deadline: Dec 26, 2026 @ 5:00pm EST <a>Join hackathon</a> <h3>Who can participate</h3> Ages 13+ only Students only All countries/territories, excluding standard exceptions View full rules Online | Public";
const html2 = html1.replace("Dec 26", "Dec 27");

let db, cookie, userId;
const req = (path, body, method = body === undefined ? "GET" : "POST") =>
  serve(
    new Request(origin + path, {
      method,
      headers: {
        "content-type": "application/json",
        origin,
        cookie: cookie || "",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );

before(async () => {
  process.env.REGISTRATION_POLICY = "open";
  db = await localDb();
  const res = await req("/api/auth/register", {
    name: "Verifier",
    email: "verifier@example.org",
    password,
  });
  assert.equal(res.status, 201);
  cookie = res.headers.get("set-cookie").split(";")[0];
  userId = (await res.json()).user.id;
});

after(async () => {
  await db?.close();
});

test("End-to-end automatic verification pipeline: collect -> persist -> /api/board summary -> /api/discover detail", async () => {
  const t0 = performance.now();
  const first = await collect(
    emptyCache,
    "2026-12-23T10:00",
    async (url) => {
      if (url.includes("/api/")) return JSON.stringify({ hackathons: [listing] });
      if (url === listing.url) return html1;
      throw new Error("HTTP 503");
    },
    { nowMs: Date.parse("2026-12-23T10:00:00+05:30") },
  );
  const collectMs = (performance.now() - t0).toFixed(1);

  const ev = first.events.find((e) => e.link === listing.url);
  assert.ok(ev);
  assert.equal(ev.deadline, ""); // submission-only never copied into registration deadline
  assert.equal(ev.fees, ""); // missing fee never inferred "Free"

  const vr = first.verification?.[ev.id];
  assert.ok(vr, "Expected automatic field-level verification record");
  assert.ok(vr.evidence.length >= 1, "Expected automatic evidence record");
  assert.equal(vr.availability, "AVAILABLE");
  assert.equal(vr.linkStatus, "VERIFIED");
  assert.equal(vr.legacy, false);
  assert.ok(vr.fields.submission.verifiedAt);

  // Persist into PGlite public-feed-v3
  assert.equal(await writeCache(0, first), true);

  // Retrieve compact summary via /api/board
  const boardRes = await req("/api/board");
  const boardText = await boardRes.text();
  const boardJson = JSON.parse(boardText);
  assert.ok(boardJson.verificationSummary?.[ev.id]);
  assert.equal(boardJson.verificationSummary[ev.id].availability, "AVAILABLE");

  // Save personal bookmark & category on this event
  assert.equal(
    (
      await req(
        "/api/board",
        {
          owner: userId,
          eventId: ev.id,
          saved: true,
          category: "Verified Pick",
        },
        "PATCH",
      )
    ).status,
    200,
  );

  // Retrieve detailed evidence on demand via /api/discover?eventId=...
  const detailRes = await req(
    "/api/discover?eventId=" + encodeURIComponent(ev.id),
  );
  const detailText = await detailRes.text();
  const detailJson = JSON.parse(detailText);
  assert.ok(detailJson.verificationDetail);
  assert.ok(detailJson.verificationDetail.evidence.length >= 1);

  // Repeated identical refresh creates NO duplicate evidence or history
  const identical = await collect(
    first,
    "2026-12-24T10:00",
    async (url) => {
      if (url.includes("/api/")) return JSON.stringify({ hackathons: [listing] });
      if (url === listing.url) return html1;
      throw new Error("HTTP 503");
    },
    { nowMs: Date.parse("2026-12-24T10:00:00+05:30") },
  );
  assert.equal(
    identical.verification[ev.id].evidence.length,
    first.verification[ev.id].evidence.length,
  );
  assert.equal(
    (identical.history || []).length,
    (first.history || []).length,
  );

  // Updated submission deadline creates verification history
  const updated = await collect(
    identical,
    "2026-12-25T10:00",
    async (url) => {
      if (url.includes("/api/")) return JSON.stringify({ hackathons: [listing] });
      if (url === listing.url) return html2;
      throw new Error("HTTP 503");
    },
    { nowMs: Date.parse("2026-12-25T10:00:00+05:30") },
  );
  assert.ok(
    (updated.history || []).some(
      (h) => h.eventId === ev.id && h.field === "submission",
    ),
  );

  // HTTP 503 preserves previous verified values & timestamps, sets TEMPORARILY_UNAVAILABLE
  const failed = await collect(
    updated,
    "2026-12-26T10:00",
    async () => {
      throw new Error("HTTP 503");
    },
    { nowMs: Date.parse("2026-12-26T10:00:00+05:30") },
  );
  assert.equal(failed.verification[ev.id].availability, "TEMPORARILY_UNAVAILABLE");
  assert.equal(
    failed.verification[ev.id].fields.submission.verifiedAt,
    updated.verification[ev.id].fields.submission.verifiedAt,
  );

  // Reviewer correction (MANUAL_REVIEW) survives weaker automatic refresh
  const reviewed = applyReview(
    failed,
    {
      id: ev.id,
      link: ev.link,
      confirmedOnOfficialPage: true,
      fields: { submission: "2026-12-29", submissionTime: "18:00" },
    },
    "2026-12-23T17:00",
  );
  assert.ok(reviewed);
  assert.equal(
    reviewed.verification[ev.id].fields.submission.sourceType,
    "MANUAL_REVIEW",
  );
  const afterAuto = await collect(reviewed, "2026-12-23T18:00", async (url) => {
    if (url.includes("/api/")) return JSON.stringify({ hackathons: [listing] });
    if (url === listing.url) return html1;
    throw new Error("HTTP 503");
  });
  assert.equal(
    afterAuto.verification[ev.id].fields.submission.value,
    "2026-12-29",
  );

  // Persist updated feed & verify personal bookmark + category stayed intact
  const { revision } = await readCache();
  assert.equal(await writeCache(revision, afterAuto), true);
  const finalBoard = await (await req("/api/board")).json();
  const finalEv = finalBoard.board.events.find((e) => e.id === ev.id);
  assert.equal(finalEv.saved, true);
  assert.equal(finalEv.category, "Verified Pick");

  console.log(
    `FEED_PERF collect_ms=${collectMs} board_bytes=${boardText.length} detail_bytes=${detailText.length} cache_bytes=${JSON.stringify(afterAuto).length} evidence_count=${afterAuto.verification[ev.id].evidence.length} history_count=${(afterAuto.history || []).length}`,
  );
});

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
import { initial, canonical } from "../app/data.ts";
import { initialCatalog, repairCatalog } from "../app/catalog.ts";

let db, invite, adminCookie, userACookie, userBCookie, adminId, userAId, userBId;
const origin = "https://app.example.test";
const password = "Aa1" + randomUUID();
const pkgVersion = JSON.parse(await readFile("package.json", "utf8")).version;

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

async function makeUser(name) {
  const res = await req("/api/auth/register", "", {
    name,
    email: `${name}@example.org`,
    password,
    invite,
  });
  assert.equal(res.status, 201);
  const cookie = res.headers.get("set-cookie").split(";")[0];
  const { user } = await (await req("/api/auth/me", cookie)).json();
  return { cookie, id: user.id };
}

before(async () => {
  invite = randomUUID();
  process.env.REGISTRATION_POLICY = "invite";
  process.env.SIGNUP_INVITE = invite;
  db = await localDb();
  const a = await makeUser("AdminTwo");
  const u1 = await makeUser("MemberOne");
  const u2 = await makeUser("MemberTwo");
  adminCookie = a.cookie;
  adminId = a.id;
  userACookie = u1.cookie;
  userAId = u1.id;
  userBCookie = u2.cookie;
  userBId = u2.id;
  await db.query(
    "INSERT INTO hackradar.admins(user_id, granted_at, granted_by) VALUES ($1,$2,'test-owner')",
    [adminId, new Date().toISOString()],
  );
  await db.query(
    "INSERT INTO hackradar.team_memberships(user_id, role, status, updated_at) VALUES ($1,'member','active',$2)",
    [userAId, new Date().toISOString()],
  );
});

after(async () => {
  await db?.close();
});

test("Legacy 6-event workspace is safely repaired without resurrecting muted events", async () => {
  const full = initialCatalog();
  assert.ok(full.events.length > initial.events.length);
  const mutedTarget = full.events.find(
    (e) => !initial.events.some((x) => x.id === e.id),
  );
  assert.ok(mutedTarget);
  const mutedLink = canonical(mutedTarget.link);

  // Simulate legacy 6-event shared-workspace-v1 with one intentionally muted starter
  await db.query(
    "INSERT INTO hackradar.boards(id, revision, payload) VALUES ($1, 1, $2)",
    [
      "shared-workspace-v1",
      JSON.stringify({
        events: initial.events,
        members: [],
        muted: [mutedLink],
      }),
    ],
  );
  const loaded = await (await req("/api/board", userACookie)).json();
  // Legacy unverified rows from initial.events may still be preserved for history,
  // while missing eligible starters are repaired and the muted starter is NEVER resurrected.
  assert.ok(loaded.board.events.length >= full.events.length - 1);
  assert.ok(loaded.board.events.length > initial.events.length);
  assert.ok(
    !loaded.board.events.some((e) => canonical(e.link) === mutedLink),
  );

  // Direct repairCatalog unit check: idempotent on already-complete catalog
  const repaired = repairCatalog(full);
  assert.equal(repaired.events.length, full.events.length);
});

test("PATCH personal event metadata survives concurrent registration & shared updates (never 403)", async () => {
  const initialA = await (await req("/api/board", userACookie)).json();
  const targetEvent = initialA.board.events[0];

  // User B registers a new user & Admin updates shared catalog/team concurrently
  await makeUser("ConcurrentNewUser");
  const adminLoaded = await (await req("/api/board", adminCookie)).json();
  adminLoaded.board.members = [
    { id: "m-1", name: "Shared Member", role: "Dev", email: "", college: "" },
  ];
  assert.equal(
    (await req("/api/board", adminCookie, adminLoaded, "PUT")).status,
    200,
  );

  // User A saves bookmark, category, and Unicode/Tamil note using stale client state
  const patchRes = await req(
    "/api/board",
    userACookie,
    {
      owner: userAId,
      eventId: targetEvent.id,
      saved: true,
      category: "Top Priority",
      notes: "தமிழ் குறிப்பு — prepare PPT",
    },
    "PATCH",
  );
  assert.equal(patchRes.status, 200);

  // Verify persistence and strict isolation from User B
  const afterA = await (await req("/api/board", userACookie)).json();
  const evA = afterA.board.events.find((e) => e.id === targetEvent.id);
  assert.equal(evA.saved, true);
  assert.equal(evA.category, "Top Priority");
  assert.equal(evA.notes, "தமிழ் குறிப்பு — prepare PPT");

  const afterB = await (await req("/api/board", userBCookie)).json();
  const evB = afterB.board.events.find((e) => e.id === targetEvent.id);
  assert.equal(evB.saved, false);
  assert.equal(evB.category, "");
  assert.notEqual(evB.notes, "தமிழ் குறிப்பு — prepare PPT");

  // Rejects nonexistent eventId (404) and mismatched owner (409)
  assert.equal(
    (
      await req(
        "/api/board",
        userACookie,
        { owner: userAId, eventId: "does-not-exist-999", saved: true },
        "PATCH",
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await req(
        "/api/board",
        userACookie,
        { owner: userBId, eventId: targetEvent.id, saved: true },
        "PATCH",
      )
    ).status,
    409,
  );
});

test("Stale revision on PUT returns HTTP 409 Conflict (never 403)", async () => {
  const stale = await (await req("/api/board", userACookie)).json();
  // Bump revision via PATCH
  assert.equal(
    (
      await req(
        "/api/board",
        userACookie,
        {
          owner: userAId,
          eventId: stale.board.events[0].id,
          category: "Shortlisted",
        },
        "PATCH",
      )
    ).status,
    200,
  );
  const putRes = await req("/api/board", userACookie, stale, "PUT");
  assert.equal(putRes.status, 409);
});

test("Server-side drafts isolate per user and reject forbidden secret keys", async () => {
  assert.equal((await req("/api/drafts")).status, 401);
  assert.equal(
    (
      await req(
        "/api/drafts",
        userACookie,
        {
          scope: "profile",
          key: "main",
          data: { password: "never-store-this" },
        },
        "PUT",
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await req(
        "/api/drafts",
        userACookie,
        {
          scope: "project",
          key: "sprint",
          data: { title: "Draft Project", notes: "அகழ்வாராய்ச்சி note" },
        },
        "PUT",
      )
    ).status,
    200,
  );
  const aDrafts = await (await req("/api/drafts", userACookie)).json();
  const bDrafts = await (await req("/api/drafts", userBCookie)).json();
  assert.equal(aDrafts.drafts["project:sprint"].data.title, "Draft Project");
  assert.equal(bDrafts.drafts["project:sprint"], undefined);

  assert.equal(
    (
      await req(
        "/api/drafts",
        userACookie,
        { scope: "project", key: "sprint" },
        "DELETE",
      )
    ).status,
    200,
  );
  const cleared = await (await req("/api/drafts", userACookie)).json();
  assert.equal(cleared.drafts["project:sprint"], undefined);
});

test("Scoped backup/export uses real package version, excludes secrets, and enforces RBAC", async () => {
  assert.equal((await req("/api/backup?scope=personal")).status, 401);
  assert.equal(
    (await req("/api/backup?scope=admin", userACookie)).status,
    403,
  );

  const personal = await (
    await req("/api/backup?scope=personal", userACookie)
  ).json();
  assert.equal(personal.format, "hackradar-backup");
  assert.equal(personal.version, 2);
  assert.equal(personal.appVersion, pkgVersion);
  assert.equal(personal.scope, "personal");
  assert.equal(personal.hub, undefined);
  assert.ok(personal.excluded.includes("password_hashes"));
  assert.ok(personal.excluded.includes("sessions"));
  assert.ok(personal.excluded.includes("invitation_secrets"));

  const adminBackup = await (
    await req("/api/backup?scope=admin", adminCookie)
  ).json();
  assert.equal(adminBackup.scope, "admin");
  assert.equal(adminBackup.appVersion, pkgVersion);
  assert.ok(adminBackup.counts.events >= initial.events.length);

  // Non-admin cannot restore an admin backup
  assert.equal(
    (
      await req("/api/backup", userACookie, {
        mode: "preview",
        backup: adminBackup,
      })
    ).status,
    403,
  );

  // Preview + safe merge apply on personal backup (v2) and legacy v1 raw board
  const preview = await (
    await req("/api/backup", userACookie, {
      mode: "preview",
      backup: personal,
    })
  ).json();
  assert.equal(preview.mode, "preview");
  assert.equal(preview.version, 2);

  const legacyPreview = await (
    await req("/api/backup", userACookie, {
      mode: "preview",
      backup: personal.board,
    })
  ).json();
  assert.equal(legacyPreview.version, 1);

  assert.equal(
    (
      await req("/api/backup", userACookie, {
        mode: "apply",
        strategy: "replace",
        confirm: false,
        backup: personal,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await req("/api/backup", userACookie, {
        mode: "apply",
        strategy: "merge",
        confirm: true,
        previewId: preview.previewId,
        backup: personal,
      })
    ).status,
    200,
  );
});

test("Restore preview returns revision and rejects stale expectedRevision with HTTP 409", async () => {
  const personal = await (
    await req("/api/backup?scope=personal", userACookie)
  ).json();
  const preview = await (
    await req("/api/backup", userACookie, {
      mode: "preview",
      backup: personal,
    })
  ).json();
  assert.equal(typeof preview.revision, "number");

  // Mutate workspace after preview
  const loaded = await (await req("/api/board", userACookie)).json();
  await req(
    "/api/board",
    userACookie,
    {
      owner: userAId,
      eventId: loaded.board.events[0].id,
      saved: !loaded.board.events[0].saved,
    },
    "PATCH",
  );

  // Applying with stale expectedRevision must return 409 Conflict
  const staleRes = await req("/api/backup", userACookie, {
    mode: "apply",
    strategy: "merge",
    expectedRevision: preview.revision,
    previewId: preview.previewId,
    backup: personal,
  });
  assert.equal(staleRes.status, 409);
});

test("Regular user personal category create/rename/remove persists independently", async () => {
  const loadedA = await (await req("/api/board", userACookie)).json();
  const evId = loadedA.board.events[1].id;

  // Create & assign
  assert.equal(
    (
      await req(
        "/api/board",
        userACookie,
        { owner: userAId, eventId: evId, category: "Finals List" },
        "PATCH",
      )
    ).status,
    200,
  );
  // Rename
  assert.equal(
    (
      await req(
        "/api/board",
        userACookie,
        { owner: userAId, eventId: evId, category: "Priority Finals" },
        "PATCH",
      )
    ).status,
    200,
  );
  const checkA = await (await req("/api/board", userACookie)).json();
  assert.equal(
    checkA.board.events.find((e) => e.id === evId).category,
    "Priority Finals",
  );
  // User B remains independent
  const checkB = await (await req("/api/board", userBCookie)).json();
  assert.notEqual(
    checkB.board.events.find((e) => e.id === evId).category,
    "Priority Finals",
  );
  // Remove
  assert.equal(
    (
      await req(
        "/api/board",
        userACookie,
        { owner: userAId, eventId: evId, category: "" },
        "PATCH",
      )
    ).status,
    200,
  );
  const clearedA = await (await req("/api/board", userACookie)).json();
  assert.equal(clearedA.board.events.find((e) => e.id === evId).category, "");
});

test("Draft 30-day retention pruning and performance measurements", async () => {
  // Seed an expired 40-day-old draft directly for User A
  const oldTs = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
  await db.query(
    "INSERT INTO hackradar.boards(id, revision, payload) VALUES ($1, 1, $2) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, revision = hackradar.boards.revision + 1",
    [
      "draft:" + userAId,
      JSON.stringify({
        "note:expired": {
          scope: "note",
          key: "expired",
          data: { notes: "old" },
          updatedAt: oldTs,
        },
      }),
    ],
  );
  // Saving a fresh draft prunes expired entries
  assert.equal(
    (
      await req(
        "/api/drafts",
        userACookie,
        { scope: "note", key: "fresh", data: { notes: "current" } },
        "PUT",
      )
    ).status,
    200,
  );
  const draftsRes = await (await req("/api/drafts", userACookie)).json();
  assert.equal(draftsRes.drafts["note:expired"], undefined);
  assert.equal(draftsRes.drafts["note:fresh"].data.notes, "current");

  // Performance measurements (actual bytes & timings)
  const tBoard = performance.now();
  const boardRes = await req("/api/board", userACookie);
  const boardText = await boardRes.text();
  const boardMs = (performance.now() - tBoard).toFixed(1);
  const boardJson = JSON.parse(boardText);

  const patchBody = JSON.stringify({
    owner: userAId,
    eventId: boardJson.board.events[0].id,
    saved: true,
  });
  const tPatch = performance.now();
  const patchRes = await req(
    "/api/board",
    userACookie,
    JSON.parse(patchBody),
    "PATCH",
  );
  const patchText = await patchRes.text();
  const patchMs = (performance.now() - tPatch).toFixed(1);

  const putBody = JSON.stringify({
    owner: userAId,
    revision: JSON.parse(patchText).revision,
    board: boardJson.board,
  });

  const tBackupP = performance.now();
  const bpText = await (
    await req("/api/backup?scope=personal", userACookie)
  ).text();
  const bpMs = (performance.now() - tBackupP).toFixed(1);

  const tBackupA = performance.now();
  const baText = await (
    await req("/api/backup?scope=admin", adminCookie)
  ).text();
  const baMs = (performance.now() - tBackupA).toFixed(1);

  console.log(
    `PERF_METRICS board_bytes=${boardText.length} board_ms=${boardMs} patch_req_bytes=${patchBody.length} patch_res_bytes=${patchText.length} patch_ms=${patchMs} full_put_req_bytes=${putBody.length} backup_personal_bytes=${bpText.length} backup_personal_ms=${bpMs} backup_admin_bytes=${baText.length} backup_admin_ms=${baMs}`,
  );
});

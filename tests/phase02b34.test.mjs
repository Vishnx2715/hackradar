import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";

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

before(async () => {
  process.env.REGISTRATION_POLICY = "open";
  db = await localDb();
  const res = await req("/api/auth/register", "", {
    name: "RestoreAdmin",
    email: "restoreadmin@example.org",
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

test("Identical backup reports zero updated events/projects; changed event & new project report exact counts", async () => {
  const backup = await (
    await req("/api/backup?scope=personal", adminCookie)
  ).json();

  const pvSame = await (
    await req("/api/backup", adminCookie, {
      mode: "preview",
      strategy: "merge",
      backup,
    })
  ).json();
  assert.equal(pvSame.diff.update.events, 0);
  assert.equal(pvSame.diff.update.projects, 0);
  assert.equal(pvSame.diff.add.events, 0);
  assert.equal(pvSame.diff.add.projects, 0);
  assert.ok(pvSame.diff.unchanged.events > 0);
  assert.deepEqual(pvSame.diff.exportOnly, ["authorized_chats"]);

  const modified = structuredClone(backup);
  modified.board.events[0].notes = "Updated semantic note";
  modified.board.projects.push({
    eventId: modified.board.events[0].id,
    title: "New Project",
    idea: "Test",
    status: "Planning",
    due: "",
    notes: "",
    members: [],
    tasks: [],
  });

  const pvMod = await (
    await req("/api/backup", adminCookie, {
      mode: "preview",
      strategy: "merge",
      backup: modified,
    })
  ).json();
  assert.equal(pvMod.diff.update.events, 1);
  assert.equal(pvMod.diff.add.projects, 1);
});

test("Strategy binding: merge previewId rejected for replace, fresh replace previewId succeeds, replay rejected", async () => {
  const backup = await (
    await req("/api/backup?scope=personal", adminCookie)
  ).json();
  const pvMerge = await (
    await req("/api/backup", adminCookie, {
      mode: "preview",
      strategy: "merge",
      backup,
    })
  ).json();

  // Attempting to apply a merge previewId with strategy: replace -> 409
  const mismatch = await req("/api/backup", adminCookie, {
    mode: "apply",
    strategy: "replace",
    confirm: true,
    expectedRevision: pvMerge.revision,
    previewId: pvMerge.previewId,
    backup,
  });
  assert.equal(mismatch.status, 409);

  // Fresh replace previewId succeeds
  const pvReplace = await (
    await req("/api/backup", adminCookie, {
      mode: "preview",
      strategy: "replace",
      backup,
    })
  ).json();
  const ok = await req("/api/backup", adminCookie, {
    mode: "apply",
    strategy: "replace",
    confirm: true,
    expectedRevision: pvReplace.revision,
    previewId: pvReplace.previewId,
    backup,
  });
  assert.equal(ok.status, 200);

  // Replaying consumed previewId -> 409
  const replay = await req("/api/backup", adminCookie, {
    mode: "apply",
    strategy: "replace",
    confirm: true,
    expectedRevision: pvReplace.revision,
    previewId: pvReplace.previewId,
    backup,
  });
  assert.equal(replay.status, 409);
});

test("Expired backup-preview rows are physically cleaned up without deleting valid previews", async () => {
  const backup = await (
    await req("/api/backup?scope=personal", adminCookie)
  ).json();
  const validPv = await (
    await req("/api/backup", adminCookie, {
      mode: "preview",
      strategy: "merge",
      backup,
    })
  ).json();
  await db.query(
    "INSERT INTO hackradar.boards(id, revision, payload) VALUES ($1, 1, $2)",
    [
      "backup-preview:expired-fixture",
      JSON.stringify({
        userId: adminId,
        scope: "personal",
        strategy: "merge",
        backupHash: "deadbeef",
        revision: 0,
        storeRevisions: {},
        expiresAt: Date.now() - 60_000,
      }),
    ],
  );
  // Next preview triggers opportunistic cleanup
  await req("/api/backup", adminCookie, {
    mode: "preview",
    strategy: "merge",
    backup,
  });
  const expiredLeft = await db.query(
    "SELECT id FROM hackradar.boards WHERE id = 'backup-preview:expired-fixture'",
  );
  const validLeft = await db.query(
    "SELECT id FROM hackradar.boards WHERE id = $1",
    ["backup-preview:" + validPv.previewId],
  );
  assert.equal(expiredLeft.rows.length, 0);
  assert.equal(validLeft.rows.length, 1);
});

test("No seen-shared writes occur on GET or PUT /api/board (trigger-safe)", async () => {
  await db.exec(`
    CREATE FUNCTION block_seen_shared() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'seen-shared must not be written'; END; $$;
    CREATE TRIGGER trg_block_seen BEFORE INSERT OR UPDATE ON hackradar.boards
    FOR EACH ROW WHEN (NEW.id LIKE 'seen-shared:%') EXECUTE FUNCTION block_seen_shared();
  `);
  try {
    const loaded = await (await req("/api/board", adminCookie)).json();
    loaded.board.profile.college = "No Seen Shared College";
    const putRes = await req(
      "/api/board",
      adminCookie,
      {
        owner: loaded.owner,
        revision: loaded.revision,
        sharedRevision: loaded.sharedRevision,
        board: loaded.board,
      },
      "PUT",
    );
    assert.equal(putRes.status, 200);
    const after = await (await req("/api/board", adminCookie)).json();
    assert.equal(after.board.profile.college, "No Seen Shared College");

    // Missing sharedRevision on shared edit still returns 409
    after.board.events[0].prizes = "Attempt without sharedRevision";
    const missingRev = await req(
      "/api/board",
      adminCookie,
      {
        owner: after.owner,
        revision: after.revision,
        board: after.board,
      },
      "PUT",
    );
    assert.equal(missingRev.status, 409);
  } finally {
    await db.exec(
      "DROP TRIGGER trg_block_seen ON hackradar.boards; DROP FUNCTION block_seen_shared();",
    );
  }
});

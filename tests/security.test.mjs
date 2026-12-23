import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
import { refreshAfter } from "../app/timing.ts";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

let db, invite, first, second, adminSession, adminId, firstId, secondId;
const endpoint = "https://app.example.test";
const password = "Aa1" + randomUUID();
const request = (
  path,
  cookie = "",
  body,
  extra = {},
  method = body === undefined ? "GET" : "POST",
) =>
  serve(
    new Request(endpoint + path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: endpoint,
        cookie,
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    }),
  );
const signup = (name, fields = {}) =>
  request("/api/auth/register", "", {
    name,
    email: name + "@example.org",
    password,
    invite,
    ...fields,
  });
async function account(name, fields = {}) {
  const r = await signup(name, fields);
  assert.equal(r.status, 201);
  const h = r.headers.get("set-cookie");
  for (const flag of ["Secure", "HttpOnly", "SameSite=Lax"])
    assert.ok(h.includes(flag));
  return h.split(";")[0];
}
async function userIdOf(cookie) {
  const { user } = await (await request("/api/auth/me", cookie)).json();
  return user.id;
}
before(async () => {
  invite = randomUUID();
  process.env.REGISTRATION_POLICY = "invite";
  process.env.SIGNUP_INVITE = invite;
  db = await localDb();
  await db.query("INSERT INTO hackradar.boards VALUES ($1,$2,$3)", [
    "team",
    1,
    JSON.stringify({ private: "legacy" }),
  ]);
  first = await account("Alice");
  second = await account("Bobby");
  adminSession = await account("PlatformAdmin", {
    email: "platform-admin@example.org",
  });
  firstId = await userIdOf(first);
  secondId = await userIdOf(second);
  adminId = await userIdOf(adminSession);
  // Explicit DB-owner provisioning (never automatic or email-based).
  await db.query(
    "INSERT INTO hackradar.admins(user_id, granted_at, granted_by) VALUES ($1,$2,'test-owner')",
    [adminId, new Date().toISOString()],
  );
});
after(async () => {
  await db?.close();
});
test("Private routes require sessions. Unlisted routes and configuration files stay unavailable", async () => {
  for (const path of [
    "/api/auth/me",
    "/api/board",
    "/api/discover",
    "/api/review",
    "/api/hub",
    "/api/chat?channel=team",
  ])
    assert.equal((await request(path)).status, 401);
  for (const path of [
    "/admin",
    "/api/admin",
    "/.env",
    "/.git/config",
    "/wrangler.json",
    "/api/board/123",
    "/server/endpoint.ts",
    "/api/key",
  ])
    assert.equal((await request(path, first)).status, 404);
  assert.equal((await request("/")).status, 200);
  assert.equal((await request("/api/auth/policy")).status, 200);
  assert.equal(
    (await request("/api/board", "", undefined, { "x-api-key": invite }))
      .status,
    401,
  );
  assert.equal((await request("/api/board?user=other", first)).status, 400);
});
test("Registration policies: invite-only, open, and disabled enforced server-side", async () => {
  await db.query("DELETE FROM hackradar.rate_limits");
  try {
    // Invite-only mode (default)
    process.env.REGISTRATION_POLICY = "invite";
    assert.equal((await (await request("/api/auth/policy")).json()).policy, "invite");
    assert.equal((await signup("Carol", { invite: "wrong-code" })).status, 403);
    assert.equal((await signup("Carol", { invite: "" })).status, 403);
    assert.equal((await signup("Carol", { password: "short" })).status, 400);
    assert.equal((await signup("Carol", { password: "lowercase123" })).status, 400);
    assert.equal((await signup("Carol", { password: "UPPERCASE123" })).status, 400);
    assert.equal((await signup("Carol", { password: "NoNumbersHere" })).status, 400);
    assert.equal((await signup("Carol", { role: "admin" })).status, 400);
    assert.equal((await signup("Carol", { isAdmin: true })).status, 400);
    assert.equal((await signup("Alice")).status, 409);

    // Disabled mode blocks signup while existing logins keep working
    process.env.REGISTRATION_POLICY = "disabled";
    assert.equal((await (await request("/api/auth/policy")).json()).policy, "disabled");
    assert.equal((await signup("DisabledUser")).status, 403);
    assert.equal(
      (
        await request("/api/auth/login", "", {
          email: "Alice@example.org",
          password,
        })
      ).status,
      200,
    );

    // Open mode grants ordinary permissions only and does NOT auto-join private team
    process.env.REGISTRATION_POLICY = "open";
    const openCookie = await account("OpenUser", { invite: "" });
    const openMe = await (await request("/api/auth/me", openCookie)).json();
    assert.equal(openMe.isAdmin, false);
    assert.equal(openMe.isReviewer, false);
    assert.equal(openMe.isTeamMember, false);
  } finally {
    process.env.REGISTRATION_POLICY = "invite";
    await db.query("DELETE FROM hackradar.rate_limits");
  }
});
test("Email alone never grants admin privileges", async () => {
  // Even registering with the former hardcoded email grants zero privileges.
  const spoofCookie = await account("Spoofer", {
    email: "vishnuvardhanvn27@gmail.com",
  });
  const me = await (await request("/api/auth/me", spoofCookie)).json();
  assert.equal(me.isAdmin, false);
  assert.equal(me.isReviewer, false);
  assert.equal(me.isTeamMember, false);
  assert.equal((await request("/api/review", spoofCookie)).status, 403);
});
test("Independent boards, isolated legacy data, stale writes and literal punctuation", async () => {
  const a = await (await request("/api/board", first)).json();
  const b = await (await request("/api/board", second)).json();
  assert.equal(a.board.profile.name, "Alice");
  assert.equal(b.board.profile.name, "Bobby");
  assert.notEqual(a.owner, b.owner);
  const note = "O'Connor & Sons <design> — 2027";
  a.board.profile.college = note;
  const save = (session, obj) => request("/api/board", session, obj, {}, "PUT");
  assert.equal((await save(second, a)).status, 409);
  assert.equal((await save(first, a)).status, 200);
  assert.equal((await save(first, a)).status, 409);
  assert.equal(
    (await (await request("/api/board", first)).json()).board.profile.college,
    note,
  );
  assert.equal(
    (await (await request("/api/board", second)).json()).board.profile.college,
    "",
  );
  assert.equal(
    (
      await db.query("SELECT payload FROM hackradar.boards WHERE id=$1", [
        "team",
      ])
    ).rows[0].payload,
    JSON.stringify({ private: "legacy" }),
  );
  b.board.events[0].link = "data:text/plain,invalid";
  assert.equal((await save(second, b)).status, 400);
});
test("RBAC, team isolation, project chat privacy, notifications, and revocation", async () => {
  // Non-admin cannot edit shared event catalog or team directory
  const aliceBoard = await (await request("/api/board", first)).json();
  assert.equal(aliceBoard.isAdmin, false);
  assert.equal(aliceBoard.isTeamMember, false);
  aliceBoard.board.profile.skills = "React, TypeScript, Node";
  aliceBoard.board.profile.github = "https://github.com/alice";
  assert.equal(
    (await request("/api/board", first, aliceBoard, {}, "PUT")).status,
    200,
  );

  const refreshed = await (await request("/api/board", first)).json();
  const badEvent = structuredClone(refreshed);
  badEvent.board.events[0].name = "Tampered Name";
  assert.equal(
    (await request("/api/board", first, badEvent, {}, "PUT")).status,
    403,
  );
  const badTeam = structuredClone(refreshed);
  badTeam.board.members = [
    { id: "m1", name: "Bob", role: "Dev", email: "", college: "" },
  ];
  assert.equal(
    (await request("/api/board", first, badTeam, {}, "PUT")).status,
    403,
  );

  // Admin updates shared team directory; non-member Alice must NOT receive it
  const adminBoard = await (await request("/api/board", adminSession)).json();
  assert.equal(adminBoard.isAdmin, true);
  assert.equal((await request("/api/review", adminSession)).status, 200);
  adminBoard.board.members = [
    { id: "m1", name: "Teammate One", role: "Dev", email: "", college: "" },
  ];
  assert.equal(
    (await request("/api/board", adminSession, adminBoard, {}, "PUT")).status,
    200,
  );
  assert.equal(
    (await (await request("/api/board", first)).json()).board.members.length,
    0,
  );

  // Outsider blocked from Team General chat, private vault, expenses, announcements
  assert.equal((await request("/api/chat?channel=team", first)).status, 403);
  assert.equal(
    (
      await request("/api/hub", first, {
        action: "addAnnouncement",
        title: "No",
        body: "Denied",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/hub", first, {
        action: "addVault",
        title: "Deck",
        category: "PPT template",
        url: "https://example.org/deck",
      })
    ).status,
    403,
  );

  // Admin activates Alice as a team member -> she gains team directory & Team General chat
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "setTeamMemberStatus",
        userId: firstId,
        role: "member",
        status: "active",
      })
    ).status,
    200,
  );
  const aliceTeamView = await (await request("/api/board", first)).json();
  assert.equal(aliceTeamView.isTeamMember, true);
  assert.equal(aliceTeamView.board.members.length, 1);
  assert.equal(aliceTeamView.board.members[0].name, "Teammate One");

  // Team General chat: sender email is stripped from API response
  assert.equal((await request("/api/chat?channel=bad!chan", first)).status, 400);
  const posted = await request("/api/chat", adminSession, {
    channel: "team",
    text: "Welcome team!",
  });
  assert.equal(posted.status, 201);
  const postedBody = await posted.json();
  assert.equal(postedBody.message.isAdmin, true);
  assert.equal(postedBody.message.email, undefined);
  const teamRead = await (
    await request("/api/chat?channel=team", first)
  ).json();
  assert.equal(teamRead.messages.length, 1);
  assert.equal(teamRead.messages[0].email, undefined);

  // Pending applicant CANNOT access private event chat or submit ideas
  assert.equal(
    (
      await request("/api/hub", first, {
        action: "interest",
        eventId: "sprint",
        eventName: "HackSprint 3.0",
      })
    ).status,
    200,
  );
  assert.equal(
    (await request("/api/chat?channel=event:sprint", first)).status,
    403,
  );
  assert.equal(
    (
      await request("/api/hub", first, {
        action: "addIdea",
        eventId: "sprint",
        eventName: "HackSprint 3.0",
        title: "Too Early",
      })
    ).status,
    403,
  );

  // Admin approves Alice for "sprint" -> she gains access to sprint chat & ideas
  const adminHub = await (await request("/api/hub", adminSession)).json();
  assert.ok(adminHub.audit.length > 0);
  const aliceReq = adminHub.requests.find(
    (r) => r.userId === firstId && r.eventId === "sprint",
  );
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "reviewRequest",
        id: aliceReq.id,
        status: "Approved",
      })
    ).status,
    200,
  );
  assert.equal(
    (await request("/api/chat?channel=event:sprint", first)).status,
    200,
  );
  const ideaRes = await (
    await request("/api/hub", first, {
      action: "addIdea",
      eventId: "sprint",
      eventName: "HackSprint 3.0",
      title: "AI Radar",
    })
  ).json();
  assert.equal(ideaRes.ideas.length, 1);
  assert.equal(ideaRes.audit.length, 0);

  // Event chat message: outsider (Bobby) cannot read or see notification preview
  const eventPost = await request("/api/chat", first, {
    channel: "event:sprint",
    text: "Secret sprint plan",
  });
  assert.equal(eventPost.status, 201);
  const eventRead = await (
    await request("/api/chat?channel=event:sprint", adminSession)
  ).json();
  assert.equal(eventRead.messages.length, 1);
  assert.equal(
    (await request("/api/chat?channel=event:sprint", second)).status,
    403,
  );
  const outsiderHub = await (await request("/api/hub", second)).json();
  assert.equal(outsiderHub.notifications.length, 0);
  assert.equal(outsiderHub.ideas.length, 0);
  assert.equal(outsiderHub.vault.length, 0);
  assert.equal(outsiderHub.expenses.length, 0);

  // Project leader (keyed by immutable userId) can review/finalize ONLY assigned event
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "setProjectLeader",
        eventId: "sprint",
        userId: secondId,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request("/api/hub", second, {
        action: "finalizeIdea",
        id: ideaRes.ideas[0].id,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request("/api/hub", second, {
        action: "addAnnouncement",
        title: "Nope",
        body: "Not admin",
      })
    ).status,
    403,
  );
  // Bobby still cannot access unrelated event chat ("defy")
  assert.equal(
    (await request("/api/chat?channel=event:defy", second)).status,
    403,
  );

  // Non-admin cannot delete admin's message; deleting chat message removes notification
  assert.equal(
    (
      await request(
        "/api/chat",
        first,
        { channel: "team", id: postedBody.message.id },
        {},
        "DELETE",
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/api/chat",
        adminSession,
        { channel: "event:sprint", id: eventRead.messages[0].id },
        {},
        "DELETE",
      )
    ).status,
    200,
  );
  const afterDelNotifs = await (await request("/api/hub", first)).json();
  assert.ok(
    !afterDelNotifs.notifications.some((n) => n.body === "Secret sprint plan"),
  );

  // Removing team member immediately revokes Team General access
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "setTeamMemberStatus",
        userId: firstId,
        role: "member",
        status: "removed",
      })
    ).status,
    200,
  );
  assert.equal((await request("/api/chat?channel=team", first)).status, 403);
  assert.equal(
    (await (await request("/api/board", first)).json()).board.members.length,
    0,
  );
});
test("Review permission depends on server assignment only", async () => {
  assert.equal((await request("/api/review", first)).status, 403);
  assert.equal((await request("/api/review", first, {})).status, 403);
  const { user } = await (await request("/api/auth/me", first)).json();
  assert.equal(user.passwordHash, undefined);
  await db.query("INSERT INTO hackradar.reviewers(user_id) VALUES ($1)", [
    user.id,
  ]);
  assert.equal((await request("/api/review", first)).status, 200);
  assert.equal((await request("/api/review", first, {})).status, 422);
  assert.equal((await request("/api/review", second)).status, 403);
});
test("Origin, body size and content type enforced", async () => {
  assert.equal(
    (
      await request(
        "/api/auth/logout",
        first,
        {},
        { origin: "https://other.example.test" },
      )
    ).status,
    403,
  );
  assert.equal(
    (await request("/api/auth/login", "", {}, { "content-type": "text/plain" }))
      .status,
    415,
  );
  assert.equal(
    (await request("/api/auth/login", "", { text: "a".repeat(5000) })).status,
    413,
  );
  assert.equal((await request("/api/auth/login", "", null)).status, 400);
  assert.equal(
    (await request("/api/board", "hackradar_session=bad%")).status,
    401,
  );
});
test("Script policy and client files exclude server secrets", async () => {
  const response = await request("/login");
  assert.match(
    response.headers.get("Content-Security-Policy"),
    /script-src 'self';/,
  );
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  for (const name of await readdir("dist/client/assets")) {
    const content = await readFile("dist/client/assets/" + name, "utf8");
    for (const marker of [
      invite,
      "SIGNUP_INVITE",
      "password_hash",
      "DATABASE_URL",
      "SUPABASE_DB_CA",
      "postgresql://",
      "vishnuvardhanvn27@gmail.com",
    ])
      assert.equal(content.includes(marker), false);
  }
});
test("No scheduled jobs. Exact 12-hour and manual timing boundaries", async () => {
  const config = JSON.parse(await readFile("vercel.json", "utf8"));
  assert.equal(config.crons, undefined);
  const at = Date.parse("2026-12-19T14:30:00Z");
  const report = { attempt: "2026-12-19T20:00", success: "2026-12-19T20:00" };
  assert.equal(refreshAfter(report), at + 43200000);
  assert.equal(refreshAfter(report, true), at + 60000);
  assert.equal(
    refreshAfter({ ...report, attemptMs: at + 43000000 }),
    at + 43300000,
  );
  assert.equal(refreshAfter({ attempt: "", success: "" }), 0);
});
test("Concurrent visitors share a single scan, errors keep private state, and failed scans back off", async () => {
  const before = await (await request("/api/board", first)).json();
  const nativeFetch = globalThis.fetch;
  let hits = 0;
  globalThis.fetch = async () => {
    hits++;
    return new Response("offline", { status: 503 });
  };
  try {
    const post = (session) =>
      request("/api/discover", session, {}).then((r) => r.json());
    const result = await Promise.all([post(first), post(second)]);
    assert.equal(result.filter((r) => r.result === "checked").length, 1);
    assert.ok(result.some((r) => ["busy", "cached"].includes(r.result)));
    const feed = await (await request("/api/discover", first)).json();
    assert.ok(feed.report.attemptMs);
    assert.equal(feed.report.success, "");
    assert.ok(feed.report.unavailable > 0);
    assert.ok(hits > 0);
    const count = hits;
    assert.equal((await post(first)).result, "cached");
    assert.equal(hits, count);
    assert.deepEqual(
      (await (await request("/api/board", first)).json()).board,
      before.board,
    );
  } finally {
    globalThis.fetch = nativeFetch;
  }
});
test("A second account reads the shared fresh cache. Manual bypass respects cooldown. 12-hour-old cache triggers a new scan", async () => {
  const post = async (session, manual = false) =>
    (
      await request("/api/discover" + (manual ? "?manual=1" : ""), session, {})
    ).json();
  const nativeFetch = globalThis.fetch;
  const setAge = async (age) => {
    const row = (
      await db.query(
        "SELECT payload FROM hackradar.boards WHERE id='public-feed-v3'",
      )
    ).rows[0];
    const state = JSON.parse(row.payload);
    state.report.successMs = state.report.attemptMs = Date.now() - age;
    state.report.success = state.report.attempt;
    state.report.status = "SUCCESS";
    delete state.report.nextEligibleAt;
    await db.query(
      "UPDATE hackradar.boards SET payload=$1 WHERE id='public-feed-v3'",
      [JSON.stringify(state)],
    );
    await db.query("DELETE FROM hackradar.rate_limits");
  };
  let hits = 0;
  globalThis.fetch = async () => {
    hits++;
    return new Response("offline", { status: 503 });
  };
  try {
    await setAge(43140000);
    assert.equal((await post(second)).result, "cached");
    assert.equal(hits, 0);
    assert.equal((await post(first, true)).result, "checked");
    const count = hits;
    assert.ok(count > 0);
    assert.equal((await post(second, true)).result, "cooldown");
    assert.equal(hits, count);
    await setAge(43200000);
    assert.equal((await post(second)).result, "checked");
    assert.ok(hits > count);
    assert.equal((await request("/api/discover?manual=1", "", {})).status, 401);
  } finally {
    globalThis.fetch = nativeFetch;
  }
});
test("Verified scan starts a 12-hour window. Reopening reads cached events without provider requests", async () => {
  const orig = globalThis.fetch;
  const input = JSON.parse(await readFile("tests/devpost.json", "utf8"))[6];
  const listing = {
    ...input,
    id: 99012,
    url: "https://student-build.devpost.com/",
    title: "Student Build",
    submission_period_dates: "Dec 15 - 26, 2026",
  };
  const html =
    "<h1>Student Build</h1> Deadline: Dec 26, 2026 @ 5:00pm EST <a>Join hackathon</a> <h3>Who can participate</h3> Ages 13+ only Students only All countries/territories, excluding standard exceptions View full rules Online | Public";
  const realNow = Date.now;
  const base = Date.parse("2026-12-18T12:00:00Z");
  await db.query("DELETE FROM hackradar.boards WHERE id='public-feed-v3'");
  await db.query("DELETE FROM hackradar.rate_limits");
  let calls = 0;
  try {
    Date.now = () => base;
    const session = await account("Timekeeper");
    globalThis.fetch = async (url) => {
      calls++;
      if (url.includes("/api/"))
        return Response.json({ hackathons: [listing] });
      if (url === listing.url) return new Response(html);
      return new Response(null, { status: 503 });
    };
    const post = async (manual = false) =>
      (
        await request(
          "/api/discover" + (manual ? "?manual=1" : ""),
          session,
          {},
        )
      ).json();
    const firstRun = await post();
    assert.equal(firstRun.report.verified, 1);
    // Phase 02B.1: 1 verified listing while remaining starter requests return HTTP 503
    // is PARTIAL_SUCCESS, so global 12-hour successMs must NOT be set; retry uses backoff (5 min).
    assert.equal(firstRun.report.status, "PARTIAL_SUCCESS");
    assert.equal(firstRun.report.successMs, undefined);
    assert.equal(firstRun.events[0].deadline, "");
    assert.equal(firstRun.events[0].submissionTime, "03:30");
    const previous = calls;
    Date.now = () => base + 299999;
    assert.equal((await post()).result, "cached");
    assert.equal(calls, previous);
    Date.now = () => base + 300000;
    assert.equal((await post()).result, "checked");
    assert.ok(calls > previous);
  } finally {
    Date.now = realNow;
    globalThis.fetch = orig;
  }
});
test("Transfer validates owner, excludes shared data and upgrades imported password on login", async () => {
  const { parseBackup, insertBackup } = await import("../scripts/transfer.mjs");
  const { getDb } = await import("../db/index.ts");
  const { pbkdf2Sync, randomBytes } = await import("node:crypto");
  const salt = randomBytes(16);
  const hash = [
    "pbkdf2",
    100000,
    salt.toString("hex"),
    pbkdf2Sync(password, salt, 100000, 32, "sha256").toString("hex"),
  ].join("$");
  const id = randomUUID(),
    email = "legacy@example.org";
  const payload = JSON.stringify(
    (await (await request("/api/board", second)).json()).board,
  );
  const json = (key) =>
    JSON.stringify([
      {
        success: true,
        results: [
          {
            id,
            email,
            role: "admin",
            name: "Existing",
            college: "",
            team: "",
            created_at: new Date().toISOString(),
            password_hash: hash,
            board_id: key,
            payload,
          },
        ],
      },
    ]);
  assert.throws(() => parseBackup(json("team"), id));
  assert.throws(() => parseBackup(json("user:" + id), randomUUID()));
  const record = parseBackup(json("user:" + id), id);
  await insertBackup(getDb(), record);
  await assert.rejects(insertBackup(getDb(), record));
  const login = await request("/api/auth/login", "", { email, password });
  assert.equal(login.status, 200);
  const session = login.headers.get("set-cookie").split(";")[0];
  assert.equal((await request("/api/review", session)).status, 403);
  assert.equal((await (await request("/api/board", session)).json()).owner, id);
  const after = (
    await db.query("SELECT password_hash FROM hackradar.users WHERE id=$1", [
      id,
    ])
  ).rows[0];
  assert.ok(after.password_hash.startsWith("pbkdf2$600000$"));
});
test("Login, logout, logout-all, password change, expiry and request limits", async () => {
  const res = await request("/api/auth/login", "", {
    email: "Alice@example.org",
    password,
  });
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie").split(";")[0];
  assert.equal((await request("/api/auth/logout", cookie, {})).status, 200);
  assert.equal((await request("/api/auth/me", cookie)).status, 401);

  const pwUser = await account("PwdUser");
  assert.equal(
    (
      await request("/api/auth/password", pwUser, {
        currentPassword: "wrong",
        newPassword: "NewStrongPassword1",
      })
    ).status,
    401,
  );
  const pwOk = await request("/api/auth/password", pwUser, {
    currentPassword: password,
    newPassword: "NewStrongPassword1",
  });
  assert.equal(pwOk.status, 200);
  assert.equal((await request("/api/auth/me", pwUser)).status, 401);
  const freshCookie = pwOk.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (await request("/api/auth/logout-all", freshCookie, {})).status,
    200,
  );
  assert.equal((await request("/api/auth/me", freshCookie)).status, 401);

  await db.query("UPDATE hackradar.sessions SET expires_at=$1", [1]);
  assert.equal((await request("/api/auth/me", second)).status, 401);
  for (let n = 0; n < 13; n++) {
    const response = await request("/api/auth/register", "", {});
    if (n === 12) assert.equal(response.status, 429);
  }
});

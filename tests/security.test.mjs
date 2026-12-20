import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
import { refreshAfter } from "../app/timing.ts";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

let db, invite, first, second;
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
before(async () => {
  invite = randomUUID();
  process.env.SIGNUP_INVITE = invite;
  db = await localDb();
  await db.query("INSERT INTO hackradar.boards VALUES ($1,$2,$3)", [
    "team",
    1,
    JSON.stringify({ private: "legacy" }),
  ]);
  first = await account("Alice");
  second = await account("Bobby");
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
  assert.equal((await request("/")).status, 200); // Public shell, private data requires a session.
  assert.equal(
    (await request("/api/board", "", undefined, { "x-api-key": invite }))
      .status,
    401,
  );
  assert.equal((await request("/api/board?user=other", first)).status, 400);
});
test("Signup rejects privilege fields, weak passwords and duplicate accounts", async () => {
  assert.equal((await signup("Carol", { password: "short" })).status, 400);
  assert.equal((await signup("Carol", { password: "lowercase123" })).status, 400);
  assert.equal((await signup("Carol", { password: "UPPERCASE123" })).status, 400);
  assert.equal((await signup("Carol", { password: "NoNumbersHere" })).status, 400);
  assert.equal((await signup("Carol", { role: "admin" })).status, 400);
  assert.equal((await signup("Carol", { isAdmin: true })).status, 400);
  assert.equal((await signup("Alice")).status, 409);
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
test("Only admin email can edit event listings, manage team directory, or review feed", async () => {
  const nonAdmin = await (await request("/api/board", first)).json();
  assert.equal(nonAdmin.isAdmin, false);

  // Non-admin can update personal/resume profile fields
  nonAdmin.board.profile.skills = "React, TypeScript, Node";
  nonAdmin.board.profile.github = "https://github.com/alice";
  const okSave = await request("/api/board", first, nonAdmin, {}, "PUT");
  assert.equal(okSave.status, 200);
  const refreshed = await (await request("/api/board", first)).json();
  assert.equal(refreshed.board.profile.skills, "React, TypeScript, Node");

  // Non-admin cannot modify event listings or team directory
  const badEvent = structuredClone(refreshed);
  badEvent.board.events[0].name = "Tampered Name";
  assert.equal((await request("/api/board", first, badEvent, {}, "PUT")).status, 403);
  const badTeam = structuredClone(refreshed);
  badTeam.board.members = [
    { id: "m1", name: "Bob", role: "Dev", email: "", college: "" },
  ];
  assert.equal((await request("/api/board", first, badTeam, {}, "PUT")).status, 403);

  // Admin account gets isAdmin=true and full access
  const adminSession = await account("Vishnu", {
    email: "vishnuvardhanvn27@gmail.com",
  });
  const adminMe = await (await request("/api/auth/me", adminSession)).json();
  assert.equal(adminMe.isAdmin, true);
  assert.equal((await request("/api/review", adminSession)).status, 200);

  const adminBoard = await (await request("/api/board", adminSession)).json();
  assert.equal(adminBoard.isAdmin, true);
  assert.ok(
    adminBoard.board.members.some(
      (m) => m.email === "vishnuvardhanvn27@gmail.com",
    ),
  );
  adminBoard.board.members = [
    { id: "m1", name: "Teammate One", role: "Dev", email: "", college: "" },
  ];
  assert.equal(
    (await request("/api/board", adminSession, adminBoard, {}, "PUT")).status,
    200,
  );

  // Other registered users immediately see admin's updated team directory and events
  const memberView = await (await request("/api/board", first)).json();
  assert.equal(memberView.board.members.length, 1);
  assert.equal(memberView.board.members[0].name, "Teammate One");
  assert.equal(memberView.board.profile.skills, "React, TypeScript, Node");

  // Team & per-event chat: auth, validation, posting, and delete permissions
  assert.equal((await request("/api/chat?channel=team")).status, 401);
  assert.equal((await request("/api/chat?channel=bad!chan", first)).status, 400);
  const posted = await request("/api/chat", adminSession, {
    channel: "team",
    text: "Welcome team!",
  });
  assert.equal(posted.status, 201);
  const postedBody = await posted.json();
  assert.equal(postedBody.message.isAdmin, true);
  const teamRead = await (
    await request("/api/chat?channel=team", first)
  ).json();
  assert.equal(teamRead.messages.length, 1);
  assert.equal(teamRead.messages[0].text, "Welcome team!");

  const eventPost = await request("/api/chat", first, {
    channel: "event:sprint",
    text: "Who is joining HackSprint?",
  });
  assert.equal(eventPost.status, 201);
  const eventRead = await (
    await request("/api/chat?channel=event:sprint", adminSession)
  ).json();
  assert.equal(eventRead.messages.length, 1);

  // Non-admin cannot delete admin's message; admin can delete any message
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
  // Deleting a chat message also removes its matching notification for everyone
  const afterDelNotifs = await (await request("/api/hub", first)).json();
  assert.ok(
    !afterDelNotifs.notifications.some(
      (n) => n.body === "Who is joining HackSprint?",
    ),
  );

  // Team Hub API: requests, voting, announcements, vault, expenses, audit log
  assert.equal((await request("/api/hub")).status, 401);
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
    (
      await request("/api/hub", first, {
        action: "addAnnouncement",
        title: "No",
        body: "Denied",
      })
    ).status,
    403,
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
  assert.equal(ideaRes.audit.length, 0); // Audit log hidden from non-admin
  const adminHub = await (await request("/api/hub", adminSession)).json();
  assert.ok(adminHub.audit.length > 0);
  assert.equal(adminHub.requests.length, 1);
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "reviewRequest",
        id: adminHub.requests[0].id,
        status: "Approved",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "addExpense",
        eventName: "HackSprint 3.0",
        category: "Registration fee",
        amount: 500,
        paidBy: "Vishnu",
      })
    ).status,
    200,
  );

  // Scoped optional Project Leader permissions:
  // Admin assigns Bobby as leader for "sprint" only.
  assert.equal(
    (
      await request("/api/hub", first, {
        action: "setProjectLeader",
        eventId: "sprint",
        email: "Alice@example.org",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "setProjectLeader",
        eventId: "sprint",
        email: "Bobby@example.org",
        name: "Bobby",
      })
    ).status,
    200,
  );
  // Bobby can finalize idea on "sprint", and review requests on "sprint"
  assert.equal(
    (
      await request("/api/hub", second, {
        action: "finalizeIdea",
        id: ideaRes.ideas[0].id,
      })
    ).status,
    200,
  );
  // Bobby still CANNOT post announcements or access audit log or review unrelated events
  assert.equal(
    (
      await request("/api/hub", second, {
        action: "addAnnouncement",
        title: "Nope",
        body: "Still not admin",
      })
    ).status,
    403,
  );
  const bobOtherReq = await (
    await request("/api/hub", first, {
      action: "interest",
      eventId: "defy",
      eventName: "DeFy",
    })
  ).json();
  const aliceDefyReq = bobOtherReq.requests.find((r) => r.eventId === "defy");
  assert.equal(
    (
      await request("/api/hub", second, {
        action: "reviewRequest",
        id: aliceDefyReq.id,
        status: "Approved",
      })
    ).status,
    403,
  );

  // Targeted notifications: General goes to everyone; Event notice goes ONLY to approved/leader members
  assert.equal(
    (
      await request("/api/hub", first, {
        action: "sendNotification",
        scope: "all",
        title: "No",
        body: "Denied",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "sendNotification",
        scope: "all",
        title: "Team Sync",
        body: "Meeting at 8 PM IST",
      })
    ).status,
    200,
  );
  // Alice (first) is Approved on "sprint" (from earlier reviewRequest). Send event notice on "sprint".
  assert.equal(
    (
      await request("/api/hub", adminSession, {
        action: "sendNotification",
        scope: "event",
        eventId: "sprint",
        eventName: "HackSprint 3.0",
        title: "Sprint Update",
        body: "Submit PPT before 6 PM",
      })
    ).status,
    200,
  );
  const outsider = await account("Outsider");
  const aliceNotifs = await (await request("/api/hub", first)).json();
  const outsiderNotifs = await (await request("/api/hub", outsider)).json();
  // Alice receives: "Team Sync" (general), "Sprint Update" (approved event),
  // "Welcome team!" (team chat), and "Who is joining HackSprint?" (event chat).
  assert.ok(
    aliceNotifs.notifications.some((n) => n.title === "Team Sync"),
  );
  assert.ok(
    aliceNotifs.notifications.some((n) => n.title === "Sprint Update"),
  );
  assert.ok(
    aliceNotifs.notifications.some((n) => n.body === "Welcome team!"),
  );
  // Outsider sees general notifications + chat notices (isChat: true), NOT manual Sprint Update event notice
  assert.ok(
    outsiderNotifs.notifications.some((n) => n.title === "Team Sync"),
  );
  assert.ok(
    !outsiderNotifs.notifications.some((n) => n.title === "Sprint Update"),
  );

  // Change password & logout-all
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
  assert.equal((await request("/api/auth/me", freshCookie)).status, 200);
  assert.equal(
    (await request("/api/auth/logout-all", freshCookie, {})).status,
    200,
  );
  assert.equal((await request("/api/auth/me", freshCookie)).status, 401);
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
    const first = await post();
    assert.equal(first.report.verified, 1);
    assert.equal(first.report.successMs, base);
    assert.equal(first.events[0].deadline, "");
    assert.equal(first.events[0].submissionTime, "03:30");
    const previous = calls;
    Date.now = () => base + 43199999;
    assert.equal((await post()).result, "cached");
    assert.equal(calls, previous);
    Date.now = () => base + 43200000;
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
test("Login, logout, expiry and request limits", async () => {
  const res = await request("/api/auth/login", "", {
    email: "Alice@example.org",
    password,
  });
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie").split(";")[0];
  assert.equal((await request("/api/auth/logout", cookie, {})).status, 200);
  assert.equal((await request("/api/auth/me", cookie)).status, 401);
  await db.query("UPDATE hackradar.sessions SET expires_at=$1", [1]);
  assert.equal((await request("/api/auth/me", second)).status, 401);
  for (let n = 0; n < 13; n++) {
    const response = await request("/api/auth/register", "", {});
    if (n === 12) assert.equal(response.status, 429);
  }
});

// Place in tests/ at e9a0f97. Run from repository root with Node 24:
// node --import tsx --test tests/HackRadar-Audit.test.mjs
// Failing assertions describe expected corrections. Synthetic data, in-memory PGlite only.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
import { scoreMatch, findDuplicateCandidates } from "../app/deduplication.ts";
import { initial, schema } from "../app/data.ts";
import { collect, emptyCache } from "../app/feed.ts";
import { refreshAfter } from "../app/timing.ts";

let db, admin, first, second;
const origin = "https://app.example.test";
const request = (path, cookie, body, method = body ? "POST" : "GET") =>
  serve(new Request(origin + "/api/" + path, {
    method, headers: {origin, cookie, "content-type": "application/json"},
    body: JSON.stringify(body)
  }));
async function createLocalAdmin(name) {
  const res = await request("auth/register", "", {
    email: name + "@example.org", name, password: "Aa1" + randomUUID()
  });
  assert.equal(res.status, 201);
  const {user} = await res.json();
  await db.query("INSERT INTO hackradar.admins(user_id, granted_at) VALUES ($1,'fixture')", [user.id]);
  return res.headers.get("set-cookie").split(";")[0];
}
const putFixture = (id, payload) => db.query(
  "INSERT INTO hackradar.boards (id,revision,payload) VALUES ($1,1,$2) ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload,revision=hackradar.boards.revision+1",
  [id, JSON.stringify(payload)]
);
const load = async cookie => (await request("board",cookie)).json();
const row = obj => schema.shape.events.element.parse(obj);
const a = {...initial.events[0], id:"alpha", name:"Campus Codefest",
  link:"https://first.example.org/campus", source:"https://second.example.org/campus",
  organizer:"RTC", submission:"2027-01-25", country:"India"};
const b = {...a, id:"beta", link:a.source, source:a.link};
const t = Date.parse("2026-12-24T00:00:00Z");
let discoveryCalls = 0;
async function mock(url) {
  if(url.includes("/api/")) { discoveryCalls++; return '{"hackathons":[]}'; }
  if(url==="https://hacksprint-3.devfolio.co/schedule")
    return "08 Nov 2026 (Sun) 07:45 AM Registrations begin 29 Dec 2026 (Tue) 11:59 PM Registrations end 05 Feb 2027 (Fri) 08:00 AM Hackathon starts 06 Feb 2027 (Sat) 08:00 PM Hackathon ends Kolkata (+05:30 UTC)";
  throw Error("HTTP 503");
}
before(async()=>{
  if(process.env.VERCEL || process.env.NODE_ENV==="production" || process.env.DATABASE_URL)
    throw Error("Use isolated local test process without database credentials.");
  db=await localDb();
  process.env.REGISTRATION_POLICY="open";
  admin=await createLocalAdmin("LocalOne");
  first=await collect(emptyCache,"2026-12-24T05:30",mock,{nowMs:t});
  discoveryCalls=0;
  second=await collect(first,"2026-12-24T05:35",mock,{nowMs:refreshAfter(first.report)});
});
after(async()=>{await db?.close();});

test("Control: full starter catalog on initial board",async()=>{
  const {initialCatalog}=await import("../app/catalog.ts");
  assert.equal((await load(admin)).board.events.length,initialCatalog().events.length);
});
test("Retry failed sources without refetching fresh discovery",()=>{
  assert.ok(first.report.sources["devpost:discovery"].nextEligibleAt>refreshAfter(first.report));
  assert.ok(second.report.attempt);
  assert.equal(discoveryCalls,0);
});
test("Schedule-only response cannot refresh inherited prize evidence",()=>{
  const rec=first.verification.sprint;
  assert.ok(rec.fields.deadline);
  assert.equal(rec.fields.prizes?.lastSuccessfulVerificationAt,undefined);
});
test("Same source and link must not generate a self-match",()=>{
  const matches=findDuplicateCandidates([{...a,source:a.link}]).matches;
  assert.equal(matches.filter(x=>x.a===x.b).length,0);
});
test("Generic shared home page alone cannot justify auto-merge",()=>{
  const link="https://events.example.org/";
  const v=scoreMatch({id:"1",name:"Code Night",link},{id:"2",name:"Green Makeathon",link});
  assert.equal(v.automaticMergeAllowed,false);
});
test("Cross-linked same event survives schema normalization as a candidate",()=>{
  const v=scoreMatch(row(a),row(b));
  assert.ok(["POSSIBLE_DUPLICATE","EXACT_MATCH","HIGH_CONFIDENCE_MATCH"].includes(v.decision),JSON.stringify(v));
});
test("Approved aliases collapse to one listing in actual board response",async()=>{
  const both=[row(a),row({...b,name:"RTC Campus Codefest"})];
  await putFixture("public-feed-v3",{...emptyCache,events:both});
  const ids=async()=> (await load(admin)).board.events.filter(e=>["alpha","beta"].includes(e.id)).map(e=>e.id);
  assert.equal((await ids()).length,2);
  const res=await request("intelligence",admin,{action:"approveMerge",canonicalEventId:"alpha",mergedEventId:"beta"});
  assert.equal(res.status,200);
  assert.deepEqual(await ids(),["alpha"]);
});
test("An advertised restorable team chat survives an admin backup round trip",async()=>{
  await putFixture("chat:team",{messages:[{id:"1",text:"sample"}]});
  const get=async()=> (await request("backup?scope=admin",admin)).json();
  const backup=await get();
  assert.equal(backup.counts.chatMessages,1);
  await putFixture("chat:team",{messages:[]});
  const req={mode:"preview",backup,strategy:"replace"};
  const pv=await(await request("backup",admin,req)).json();
  const apply=await request("backup",admin,{...req,mode:"apply",expectedRevision:pv.revision,previewId:pv.previewId,confirm:true});
  assert.equal(apply.status,200);
  assert.equal((await get()).counts.chatMessages,1);
});
test("Two admin edits based on same snapshot preserve independent shared changes",async()=>{
  const another=await createLocalAdmin("LocalTwo");
  const x=await load(admin), y=await load(another);
  const edit=(cookie,data)=>request("board",cookie,{owner:data.owner,revision:data.revision,sharedRevision:data.sharedRevision,board:data.board},"PUT");
  x.board.events.find(e=>e.id==="sprint").prizes="Fixture Prize";
  y.board.events.find(e=>e.id==="defy").fees="Fixture Fee";
  assert.equal((await edit(admin,x)).status,200);
  const result=await edit(another,y);
  assert.ok([200,409].includes(result.status));
  assert.equal((await load(admin)).board.events.find(e=>e.id==="sprint").prizes,"Fixture Prize");
});
test("Fresh README setup grants runtime role its RBAC reads",async()=>{
  // localDb() already ran migrations 001 and 002. Provision ephemeral role last.
  await db.exec(readFileSync("supabase/runtime-role.sql","utf8"));
  const result=await db.query("SELECT has_table_privilege('hackradar_app','hackradar.admins','select') AS admin_read,has_table_privilege('hackradar_app','hackradar.project_memberships','select') AS project_read");
  assert.deepEqual(result.rows[0],{admin_read:true,project_read:true});
});

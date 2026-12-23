// Synthetic local PGlite only. Regression expectations for de48fd0.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
let db, admin;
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
// Place in tests/ and run node --import tsx --test tests/Phase02B33-Audit.test.mjs
before(async()=>{
 if(process.env.VERCEL||process.env.NODE_ENV==="production"||process.env.DATABASE_URL) throw Error("Local isolated test process required");
 db=await localDb();
 process.env.REGISTRATION_POLICY="open";
 admin=await createLocalAdmin("TestA");
});
after(async()=>{await db?.close()});
const put=x=>request("board",admin,{owner:x.owner,revision:x.revision,sharedRevision:x.sharedRevision,board:x.board},"PUT");
const get=async()=> (await request("backup?scope=admin",admin)).json();
const chat=(...ids)=>putFixture("chat:team",{messages:ids.map(id=>({id,text:id}))});
const preview=async backup=>(await request("backup",admin,{mode:"preview",backup,strategy:"replace"})).json();
const apply=(backup,p)=>request("backup",admin,{mode:"apply",backup,expectedRevision:p.revision,previewId:p.previewId,strategy:"replace",confirm:true});
const snapshot=async()=> (await db.query("SELECT id, revision, payload FROM hackradar.boards WHERE id LIKE 'user:%' OR id IN ('shared-workspace-v1','chat:team','hub-v1') ORDER BY id")).rows;
async function failWrite(id,action){
 const beforeRows=await snapshot();
 await db.exec(`CREATE FUNCTION fail_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture write failure'; END; $$;
 CREATE TRIGGER fixture_error BEFORE INSERT OR UPDATE ON hackradar.boards FOR EACH ROW WHEN (NEW.id = '${id}') EXECUTE FUNCTION fail_fixture();`);
 try {
  const res=await action();
  assert.ok(res.status>=500);
  assert.deepEqual(await snapshot(),beforeRows);
 }finally{await db.exec("DROP TRIGGER fixture_error ON hackradar.boards; DROP FUNCTION fail_fixture();")}
}
test("Failed shared write rolls back personal changes",async()=>{
 const x=await load(admin);
 x.board.events.find(e=>e.id==="sprint").prizes="changed";
 await failWrite("shared-workspace-v1",()=>put(x));
});
test("Failed chat restore rolls back personal changes",async()=>{
 await chat("old");const b=await get();await chat("new");const p=await preview(b);
 await failWrite("chat:team",()=>apply(b,p));
});
test("Second tab preview cannot refresh first tab's stale restore",async()=>{
 await chat("old");const b=await get(),p=await preview(b);
 await chat("old","new");const b2=await get(),p2=await preview(b2);
 assert.equal(p.revision,p2.revision);
 const res=await apply(b,p);
 assert.deepEqual([res.status,(await get()).chats.team.map(m=>m.id)],[409,["old","new"]]);
});
test("Later read by same account cannot authorize stale legacy full-board edit",async()=>{
 const x=await load(admin),other=await createLocalAdmin("TestB"),y=await load(other);
 y.board.events.find(e=>e.id==="sprint").prizes="first prize";
 assert.equal((await request("board",other,y,"PUT")).status,200);
 const fresh=await load(admin);
 assert.equal(fresh.board.events.find(e=>e.id==="sprint").prizes,"first prize");
 delete x.sharedRevision;
 x.board.events.find(e=>e.id==="defy").fees="changed";
 const res=await put(x);
 const afterEdit=await load(admin);
 console.log("legacy response",res.status);
 assert.equal(afterEdit.board.events.find(e=>e.id==="sprint").prizes,"first prize");
});
test("Admin profile edit leaves shared revision unchanged",async()=>{
 const x=await load(admin);
 x.board.profile.college="Local Test College";
 const res=await put(x);
 assert.equal(res.status,200);
 const y=await load(admin);
 assert.equal(y.board.profile.college,x.board.profile.college);
 assert.equal(y.sharedRevision,x.sharedRevision);
});
import { collect, emptyCache } from "../app/feed.ts";
test("Automatic retry respects Devfolio verification cooldown",async()=>{
 const t=Date.parse("2026-12-24T00:00:00Z");
 const calls=[];
 const mock=async url=>{
   calls.push(url);
   if(url.includes("/api/"))return '{"hackathons":[]}';
   throw Error("HTTP 503");
 };
 const first=await collect(emptyCache,"2026-12-24T05:30",mock,{nowMs:t});
 const src=first.report.sources["devfolio:verify"];
 assert.ok(src && src.attemptedCount>0);
 // Model longer provider-specific cooldown while other sources are due.
 src.nextEligibleAt=t+3600000;
 const previous=calls.filter(url=>url.includes(".devfolio.co/"));
 calls.length=0;
 await collect(first,"2026-12-24T05:35",mock,{nowMs:t+300000});
 const repeated=calls.filter(url=>previous.includes(url));
 assert.deepEqual(repeated,[]);
});

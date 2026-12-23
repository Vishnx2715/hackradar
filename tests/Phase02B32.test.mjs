// Failing assertions describe expected corrections. Synthetic data, in-memory PGlite only.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { localDb } from "../scripts/database.mjs";
import { serve } from "../scripts/router.mjs";
import { initial } from "../app/data.ts";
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
import { canonical } from "../app/data.ts";
import { initialCatalog } from "../app/catalog.ts";
// Place in tests/ and run node --import tsx --test tests/Phase02B32.test.mjs
before(async()=>{
 if(process.env.VERCEL||process.env.NODE_ENV==="production"||process.env.DATABASE_URL) throw Error("Local isolated test process required");
 db=await localDb();
 process.env.REGISTRATION_POLICY="open";
 admin=await createLocalAdmin("TestA");
});
after(async()=>{await db?.close()});
const put=x=>request("board",admin,{owner:x.owner,revision:x.revision,sharedRevision:x.sharedRevision,board:x.board},"PUT");
const get=async()=> (await request("backup?scope=admin",admin)).json();
test("Successive edits from one tab use PUT response revisions",async()=>{
 const x=await load(admin);
 for(let i=1;i<=2;i++){
  x.board.events.find(e=>e.id==="sprint").prizes="entry"+i;
  const res=await put(x),j=await res.json();
  assert.equal(res.status,200,JSON.stringify(j));
  x.revision=j.revision;
  x.sharedRevision=j.sharedRevision??x.sharedRevision;
 }
 assert.equal((await load(admin)).board.events.find(e=>e.id==="sprint").prizes,"entry2");
});
test("Shared revision conflict leaves personal revision unchanged",async()=>{
 const x=await load(admin);
 x.board.events.find(e=>e.id==="sprint").prizes="conflicting";
 x.sharedRevision+=1;
 assert.equal((await put(x)).status,409);
 assert.equal((await load(admin)).revision,x.revision);
});
test("New chat after preview prevents stale replace",async()=>{
 await putFixture("chat:team",{messages:[{id:"1",text:"old"}]});
 const backup=await get(), req={mode:"preview",backup,strategy:"replace"};
 const pv=await(await request("backup",admin,req)).json();
 await putFixture("chat:team",{messages:[{id:"1",text:"old"},{id:"2",text:"new"}]});
 const res=await request("backup",admin,{...req,mode:"apply",expectedRevision:pv.revision,previewId:pv.previewId,confirm:true});
 assert.deepEqual([res.status,(await get()).chats.team.map(m=>m.id)],[409,["1","2"]]);
});
test("Editing repaired starter survives reload on legacy shared board",async()=>{
 const extra=initialCatalog().events.filter(e=>!initial.events.some(v=>v.id===e.id));
 await putFixture("shared-workspace-v1",{events:initial.events,members:[],muted:[canonical(extra[0].link)]});
 const x=await load(admin), target=b=>b.events.find(e=>e.id===extra[1].id);
 console.log("visible / exported",x.board.events.length,(await get()).board.events.length);
 target(x.board).prizes="Updated starter prize";
 const res=await put(x);
 assert.equal(res.status,200);
 assert.equal(target((await load(admin)).board).prizes,"Updated starter prize");
});

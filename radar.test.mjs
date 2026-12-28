import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "radar-test-"));
process.env.RADARLEAD_DATA_DIR = dir;
// Execute the actual TS modules, substituting only the external Firestore boundary.
const modules = new Map([["./firestore-sync", new Proxy({}, {
  get: (_, name) => name === "getFirebaseConfig" ? () => ({}) : async () => {},
})]]);
function load(name) {
  if (!name.startsWith(".")) return require(name);
  if (!modules.has(name)) {
    const source = readFileSync("src/lib/" + name.slice(2) + ".ts", "utf8");
    const compiled = ts.transpileModule(source, {compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
    }});
    const exports = {};
    new Function("exports", "require", compiled.outputText)(exports, load);
    modules.set(name, exports);
  }
  return modules.get(name);
}
const db = load("./db");
const engine = load("./radar-engine");
const { evaluate } = load("./qualification");
const originalFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = originalFetch;
  db.getDb().close();
  rmSync(dir, {recursive:true, force:true});
});

const row = { index:0, intent:"Butuh website", fit:"klinik gigi", problem:"booking masih manual", budget:"budget Rp5 juta" };
const snippet = "Butuh website klinik gigi, booking masih manual, budget Rp5 juta. 081234567890";
const c = {signal_excerpt:snippet,signal_title:"Klinik",email:"",whatsapp:"6281234567890",published:new Date().toISOString()};
test("invalid schema, missing, duplicate, foreign and fabricated evidence rejected", () => {
  for (const bad of [null, [], [{}], [null], [{...row,index:1}], [{...row,fit:1}], [{...row,problem:"website lambat"}]]) {
    assert.equal(evaluate(bad,[c]),null);
  }
  assert.equal(evaluate([row,row],[c,c]),null);
});
test("six weighted factors and gates", () => {
  const score = (patch, fields={}) => evaluate([{...row,...patch}],[{...c,...fields}]).get(0)?.score;
  assert.equal(score({}),100);
  assert.equal(score({budget:""},{published:"",whatsapp:""}),75);
  assert.equal(score({budget:"",problem:""},{published:"",whatsapp:""}),55);
  assert.equal(score({intent:""}),49);
  assert.equal(score({fit:""}),49);
  assert.equal(score({intent:"",fit:"",problem:"",budget:""}),undefined);
});
const run = ownerId => engine.runRadarSearch({ownerId,source:"LinkedIn",prompt:"website"});
const response = data => Response.json(data);
let telegram = 0;
function mock(answer) {
  globalThis.fetch = async (url, options) => {
    if (url.includes("serper.dev")) return response({organic:[{title:"Klinik",snippet,link:"https://linkedin.com/posts/abc",date:c.published}]});
    if (url.includes("telegram.org")) { telegram++; return response({ok:true}); }
    assert.ok(url.includes("googleapis.com"));
    const raw = answer(JSON.parse(options.body));
    return raw instanceof Response ? raw : response({candidates:[{content:{parts:[{text:JSON.stringify(raw)}]}}]});
  };
}
const keys = {serper_api_key:"test",gemini_api_key:"test",telegram_bot_token:"test",telegram_chat_id:"test",auto_telegram_digest:true};
test("missing Serper and failed hydration never insert demo leads or fake trends", async () => {
  await db.hydrateUserFromFirestore("empty");
  await assert.rejects(run("empty"),/Serper/);
  assert.equal(db.listLeads(undefined,"empty").length,0);
  assert.ok(db.getDashboardStats("empty").dailyTrend.every(x=>!x.found && !x.qualified));
});
test("missing key, exhausted retries and empty answers stay unscored", async () => {
  for (const owner of ["missing","busy","empty-answer"]) {
    db.updateSettings({...keys,gemini_api_key:owner==="missing"?"":"test"},owner);
    mock(()=>owner==="busy"?new Response("",{status:503}):[]);
    const result = await run(owner);
    assert.equal(result.totalQualified,0);
    assert.equal(result.leads[0].fit_score,0);
    assert.equal(result.leads[0].status,"BARU");
    assert.equal(result.leads[0].website_url,"");
    assert.equal(db.listLeads({tab:"siap_kirim"},owner).length,0);
  }
  assert.equal(telegram,0);
});
test("fallback recovers, rescoring deduplicates, outcomes stay owner scoped",async()=>{
  let attempts=0;
  mock(()=>++attempts===1?[]:[row]);
  const result = await run("busy");
  assert.equal(attempts,2);
  assert.equal(result.leads[0].fit_score,100);
  assert.equal(result.leads[0].status,"SIAP_KIRIM");
  assert.equal(telegram,1);
  assert.equal(db.listLeads(undefined,"busy").length,1);
  assert.equal((await run("busy")).leads.length,0);
  assert.equal(telegram,1);
  for(const status of ["DIBALAS","MEETING","CLOSING","SKIP"]) {
    db.updateLead(result.leads[0].id,{status,not_fit_reason:"kategori tidak cocok"},"busy");
    assert.equal(db.getOutcomeFeedback("busy")[0].status,status);
    assert.deepEqual(db.getOutcomeFeedback("missing"),[]);
  }
  mock(()=>({draft_wa:"Klaim palsu"}));
  const draft = await engine.regenerateDraftsForLead(result.leads[0],"santai","busy");
  assert.equal(draft.mode,"template");
  assert.doesNotMatch(draft.draft_wa,/Klaim palsu/);
});

test("negative intent, stale timestamps, and unsupported budget are not rewarded",()=>{
  for(const prefix of ["Tidak ","Belum ","Kami menyediakan "]) {
    assert.ok(evaluate([row],[{...c,signal_excerpt:prefix+snippet}]).get(0).score < 50);
  }
  assert.equal(evaluate([row],[{...c,published:"2 hari lalu"}]).get(0).score,100);
  assert.equal(evaluate([row],[{...c,published:"31 days ago"}]).get(0).score,90);
  assert.equal(evaluate([{...row,budget:"Rp5 juta"}],[c]).get(0).score,90);
});
test("legacy synthetic leads excluded and heuristic scores quarantined",async()=>{
  db.updateSettings(keys,"legacy");
  mock(()=>[row]);
  const [lead] = (await run("legacy")).leads;
  const sql = db.getDb();
  sql.prepare("UPDATE leads SET fit_reason=?, fit_score=86 WHERE id=?").run("heuristik",lead.id);
  assert.equal(db.listLeads(undefined,"legacy")[0].fit_score,0);
  assert.equal(db.getDashboardStats("legacy").readyToSend,0);
  sql.prepare("UPDATE leads SET company=? WHERE id=?").run("Velvet Botanica Store #1234",lead.id);
  assert.equal(db.listLeads(undefined,"legacy").length,0);
});

test("draft personalization only accepts a service from the owner profile",async()=>{
  const lead = db.listLeads(undefined,"busy")[0];
  mock(()=>({action:1,service:"Website Konversi Tinggi"}));
  const valid = await engine.regenerateDraftsForLead(lead,"santai","busy");
  assert.equal(valid.mode,"live");
  assert.match(valid.draft_wa,/Website Konversi Tinggi/);
  mock(()=>({action:1,service:"website Anda lambat"}));
  const invalid = await engine.regenerateDraftsForLead(lead,"santai","busy");
  assert.equal(invalid.mode,"template");
  assert.doesNotMatch(invalid.draft_wa,/website Anda lambat/);
});

test("legacy model 404 retries with the supported Flash Lite alias",async()=>{
  const owner="legacy-model";
  db.updateSettings({...keys,gemini_model:"gemini-2.5-flash-lite",auto_telegram_digest:false},owner);
  mock(()=>[row]);
  const transport=globalThis.fetch;
  const attempts=[];
  globalThis.fetch=async (url,options)=>{
    if(url.includes("googleapis.com")){
      attempts.push(url.split("/models/")[1].split(":")[0]);
      if(attempts.length===1)return new Response("",{status:404});
    }
    return transport(url,options);
  };
  const result=await run(owner);
  assert.deepEqual(attempts,["gemini-2.5-flash-lite","gemini-flash-lite-latest"]);
  assert.equal(result.totalQualified,1);
});

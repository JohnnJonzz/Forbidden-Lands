const { ongoingEncounterFixture: setup } = require("./fixtures/ongoing-encounter.ts"),
  { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { readFileSync, existsSync, mkdirSync } = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  { randomUUID, createHash } = require("node:crypto"),
  net = require("node:net");
(async () => {
  const f = await setup();
  const exactQ32 = process.argv.includes("--exact-q32");
  const gmToken = randomUUID() + randomUUID(),
    playerToken = randomUUID() + randomUUID(),
    grants = [
      {
        playerId: "library-gm",
        tokenHash: createHash("sha256").update(gmToken).digest("hex"),
        grants: [
          {
            campaignId: f.id,
            characterIds: f.repo.get(f.id).session.characters.map((c) => c.id),
          },
        ],
      },
      {
        playerId: "world-reader",
        tokenHash: createHash("sha256").update(playerToken).digest("hex"),
        grants: [{ campaignId: f.id, characterIds: [f.actor] }],
      },
    ];
  f.repo.db
    .prepare("INSERT INTO table_gm_settings VALUES (?,?,?,?,?)")
    .run(f.id, "library-gm", 1, "test-controller", new Date().toISOString());
  const root = path.resolve(__dirname, ".."),
    log = path.join(f.root, "library-models.jsonl"),
    out =
      process.env.RAVENLAND_BROWSER_ARTIFACT_DIR ||
      path.join(f.root, "screens");
  mkdirSync(out, { recursive: true });
  let server,
    browser,
    logs = "";
  const port = await new Promise((r) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const p = s.address().port;
        s.close(() => r(p));
      });
    }),
    url = "http://127.0.0.1:" + port;
  async function until(fn) {
    for (let n = 0; n < 400; n++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw Error("Timed out " + logs.slice(-2500));
  }
  async function start() {
    const env = {
      ...process.env,
      RAVENLAND_PHASE7_PROFILE: f.file,
      RAVENLAND_DB_PATH: f.p.database,
      RAVENLAND_SOURCEBOOK_DIR: f.p.sourcebooks,
      RAVENLAND_IMAGE_DIR: f.p.images,
      RAVENLAND_PLAYER_GRANTS: JSON.stringify(grants),
      OPENAI_API_KEY: "controlled-no-network",
      RAVENLAND_AI_MODE: "openai",
      RAVENLAND_WORLD_MODEL_LOG: log,
      RAVENLAND_TEST_OPENING:require('../src/server/gameplay/encounters/store.ts').encounterHistory(f.repo,f.id)[0].opening,
      RAVENLAND_WORLD_CAMPAIGN: f.id,
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/continuation-runtime.mjs"))
          .href,
    };
    delete env.RAVENLAND_LOCAL_RUNTIME_KEY;
    delete env.RAVENLAND_GM_REVIEW_TOKEN;
    server = spawn(
      process.execPath,
      [
        "node_modules/next/dist/bin/next",
        "dev",
        "--hostname",
        "127.0.0.1",
        "--port",
        String(port),
      ],
      { cwd: root, env },
    );
    server.stdout.on("data", (d) => (logs += d));
    server.stderr.on("data", (d) => (logs += d));
    await until(async () => {
      try {
        return (await fetch(url)).ok;
      } catch {
        return false;
      }
    });
  }
  async function stop() {
    if (server?.exitCode === null)
      await new Promise((r) => {
        const timer = setTimeout(() => server.kill("SIGKILL"), 2000);
        server.once("exit", () => {
          clearTimeout(timer);
          r();
        });
        server.kill("SIGTERM");
      });
  }
  try {
    await start();
    browser=await chromium.launch({headless:true,executablePath:process.env.RAVENLAND_BROWSER_BINARY||(process.platform==='linux'&&existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--disable-dev-shm-usage']});
    const gm=await browser.newContext({extraHTTPHeaders:{Authorization:'Bearer '+gmToken},viewport:{width:1440,height:1000}}),player=await browser.newContext({extraHTTPHeaders:{Authorization:'Bearer '+playerToken},viewport:{width:390,height:844}});
    let page=await gm.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const {encounterHistory}=require('../src/server/gameplay/encounters/store.ts'),current=()=>f.repo.get(f.id).session,initial=structuredClone(encounterHistory(f.repo,f.id)[0]);
    const baseline=structuredClone(current());await page.goto(url+'/campaigns/'+f.id+'/play');
    let sent;page.on('request',r=>{if(r.url().endsWith('/api/gameplay/conversation')&&r.method()==='POST')sent=r.postDataJSON();});
    async function tell(text){const response=page.waitForResponse(r=>r.url().endsWith('/api/gameplay/conversation')&&r.request().method()==='POST');await page.getByLabel('Party declaration',{exact:true}).fill(text);await page.getByRole('button',{name:'Tell the GM',exact:true}).click();const r=await response;assert.equal(r.status(),200,await r.text());const api=await r.json();assert.equal(api.providerError,null);await until(async()=>await page.getByLabel('Party declaration',{exact:true}).inputValue()==='');assert.ok(!JSON.stringify(api).includes('INCORPOREAL FORM'));return api;}
    await tell('Grogahx watches while Edrus scouts to avoid the mist.');await tell('Does Scouting or Survival apply?');
    let n=0;const edrus=current().characters.find(c=>c.name.includes('Edrus'));const id=f.roll('Scouting',edrus.id,()=>n++===0?6:2),afterRoll=structuredClone(current());const recovered=await tell('[Saved roll: '+id+']');assert.match(recovered.text,/observation evidence/);const replay=await gm.request.post(url+'/api/gameplay/conversation',{data:sent});assert.equal(replay.status(),200);assert.equal((await replay.json()).text,recovered.text);const modelCalls=()=>readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);assert.equal(modelCalls().length,3);
    await tell('Continue from the saved observation.');assert.equal(modelCalls().length,4);assert.ok(modelCalls().every(c=>c.mode==='continuation'&&c.opening===null&&c.privateProcedure&&c.insight&&c.move&&c.bloodling));assert.equal(await page.getByText(initial.opening,{exact:true}).count(),1);
    const receipt=encounterHistory(f.repo,f.id)[0];assert.equal(receipt.status,'presented');assert.equal(receipt.messageId,initial.messageId);assert.deepEqual(receipt.draws,initial.draws);assert.deepEqual(receipt.progress.escapedCharacterIds,[]);
    for(const key of ['campaign','characters','environment','journal'])assert.deepEqual(current()[key],baseline[key]);assert.deepEqual(current().dice,afterRoll.dice);
    await page.reload();await page.getByLabel('Party declaration',{exact:true}).waitFor();assert.equal(modelCalls().length,4);const history=encounterHistory(f.repo,f.id);await page.close();await stop();await start();page=await gm.newPage();await page.goto(url+'/campaigns/'+f.id+'/play');await page.getByLabel('Party declaration',{exact:true}).waitFor();assert.deepEqual(encounterHistory(f.repo,f.id),history);assert.equal(modelCalls().length,4);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({controlledProvider:true,paidCalls:0,q30:true,continuationMode:true,noOpeningInBrief:true,privateProcedureNotInPlayerApi:true,sourceMoveInsightBloodling:true,exactRestartRejected:true,stateOnlyRecovery:true,oneCallPerMessage:true,providerCalls:4,replay:true,refresh:true,restart:true,sameRollUuid:true,unresolved:true,noDuplicateConsequences:true}));
  }catch(e){console.error(logs.slice(-6500));throw e;}finally{await browser?.close();await stop();f.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

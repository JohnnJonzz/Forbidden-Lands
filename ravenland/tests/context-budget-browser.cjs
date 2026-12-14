const { actionFixture: setup } = require("./fixtures/action-resolution.ts"),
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
  for(let i=0;i<4;i++)await f.say('A harmless prior observation '+i,async()=>({text:'Long prior description. '.repeat(300)}));
  const seed=f.repo.get(f.id).session;
  for(let i=0;i<20;i++)seed.messages.push({id:randomUUID(),role:'gm',author:'GM',text:'Established atmospheric scene. '.repeat(100)});
  for(const c of seed.characters)c.sheet.gear.push(...Array.from({length:25},()=>({item:'Established travel tool with a long personal equipment description repeated several times to track past scenes and useful fictional properties.',quantity:'1',weight:'Normal',notes:''})));
  f.repo.db.exec('BEGIN');require('../src/server/gameplay/completion.ts').writeStationarySession(f.repo,f.id,seed);f.repo.db.exec('COMMIT');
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
        pathToFileURL(path.join(root, "tests/fixtures/context-budget-runtime.mjs"))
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
    const {encounterHistory}=require('../src/server/gameplay/encounters/store.ts'),current=()=>f.repo.get(f.id).session,initial=structuredClone(encounterHistory(f.repo,f.id)[0]),baseline=structuredClone(current());
    const wp=()=>Number(current().characters.find(c=>c.id===f.e.id).sheet.willpower);await page.goto(url+'/campaigns/'+f.id+'/play');
    let sent;page.on('request',r=>{if(r.url().endsWith('/api/gameplay/conversation')&&r.method()==='POST')sent=r.postDataJSON();});
    const composer=page.getByLabel('Party declaration',{exact:true});async function tell(text){const response=page.waitForResponse(r=>r.url().endsWith('/api/gameplay/conversation')&&r.request().method()==='POST');await composer.fill(text);await page.getByRole('button',{name:'Tell the GM',exact:true}).click();const r=await response;assert.equal(r.status(),200,await r.text());const api=await r.json();assert.equal(api.providerError,null);await until(async()=>await composer.inputValue()==='');return api;}
    const accepted=await tell('Grogahx lowers a rope for Rose, and Edrus uses Adaptive to substitute SURVIVAL for MOVE by reading the forest floor for firm footholds.');assert.doesNotMatch(accepted.text,/would you like|do you want|do you wish/i);assert.match(accepted.text,/1 WP/);assert.match(accepted.text,/situational GM ruling/);assert.equal(wp(),Number(baseline.characters.find(c=>c.id===f.e.id).sheet.willpower)-1);assert.deepEqual(current().dice,baseline.dice);
    const firstOperation=sent.operationId;
    const replay=await gm.request.post(url+'/api/gameplay/conversation',{data:sent});assert.equal(replay.status(),200);assert.equal((await replay.json()).text,accepted.text);const paid=wp();
    const sheet=await gm.newPage();await sheet.goto(url+'/campaigns/'+f.id+'/characters/'+f.e.id);const frame=sheet.frameLocator('iframe.sheet-frame');await frame.getByRole('button',{name:'Stage Survival dice',exact:true}).click();const n=current().dice.length;await frame.locator('#btn-roll-pool').click();await until(()=>current().dice.length===n+1);const card=structuredClone(current().dice.at(-1));assert.equal(card.original.skill,'Survival');assert.equal(card.metadata.attribute,'wits');assert.equal(card.phase7.substitution.forSkill,'Move');await frame.getByRole('button',{name:'Attach roll to chat',exact:true}).click();await until(async()=>(await composer.inputValue()).includes('[Saved roll: '+card.id+']'));assert.match(await composer.inputValue(),/— Survival:/);await tell(await composer.inputValue());assert.equal(wp(),paid);assert.ok(encounterHistory(f.repo,f.id)[0].progress.escapedCharacterIds.includes(f.e.id));assert.equal(encounterHistory(f.repo,f.id)[0].status,'presented');assert.equal(encounterHistory(f.repo,f.id)[0].messageId,initial.messageId);assert.deepEqual(encounterHistory(f.repo,f.id)[0].draws,initial.draws);assert.deepEqual(current().campaign,baseline.campaign);assert.deepEqual(current().environment,baseline.environment);for(const old of baseline.dice){const saved=current().dice.find(c=>c.id===old.id);assert.deepEqual(saved.result,old.result);assert.deepEqual(saved.original,old.original);}
    const models=()=>readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);assert.equal(models().length,2);assert.ok(models()[0].adaptive&&models()[0].helping&&models()[0].brokenRules&&models()[0].insightObligation);assert.equal(models()[1].actualSkill,'Survival');assert.equal(models()[1].forSkill,'Move');await sheet.close();
    const factual=await tell('So is the blood mist still present?');assert.match(factual.text,/Rose remains trapped/);assert.match((await tell('So is the blood mist still present?')).text,/Rose remains trapped/);
    const waiting=await tell('The party waits in the trees for the blood mist to pass.');assert.match(waiting.text,/Rose remains trapped/);assert.doesNotMatch(waiting.text,/want to wait|wish to wait/);
    const budgetModels=()=>readFileSync(log+'.budget','utf8').trim().split('\n').map(JSON.parse);assert.equal(budgetModels().length,5);assert.ok(budgetModels().every(x=>x.requestBytes<=96*1024));
    const receipt=f.repo.db.prepare('SELECT packet_json FROM phase7_shared_batches WHERE id=?').get(firstOperation);const diag=JSON.parse(receipt.packet_json).providerDiagnostics;assert.ok(diag.requestBudget.rawContextBytes>96*1024);assert.ok(diag.requestBudget.requestBytes<=96*1024);
    await page.reload();await composer.waitFor();assert.equal(wp(),paid);await page.close();await stop();await start();page=await gm.newPage();await page.goto(url+'/campaigns/'+f.id+'/play');await page.getByLabel('Party declaration',{exact:true}).waitFor();assert.equal(wp(),paid);assert.equal(models().length,2);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({controlledProvider:true,paidCalls:0,q30:true,declaredActionNotReconfirmed:true,ropeGmRuling:true,adaptivePreRollWpOnce:true,originalSkillSurvival:true,scopedMoveBinding:true,sourceInsightAndBroken:true,replay:true,refresh:true,restart:true,providerCalls:5,budgetUnder96KiB:true,oversizedRawContext:true,factualAndWaiting:true,oldPushEffectsUnchanged:true,quarterWeatherUnchanged:true}));
  }catch(e){console.error(logs.slice(-6500));throw e;}finally{await browser?.close();await stop();f.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

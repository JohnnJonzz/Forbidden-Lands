const { encounterFixture: setup } = require("./fixtures/encounter-director.ts"),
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
  const {SqliteMemoryRepository}=require('../src/server/ai/memory.ts'),{writeStationarySession}=require('../src/server/gameplay/completion.ts');
  const mem=new SqliteMemoryRepository(f.repo);
  const lead=mem.propose(f.id,{title:'Unlocated Henge',summary:'Alda claims an ancient henge lies somewhere north.',hexIds:[],category:'Rumor',visibility:'Party Known',knowledgeKind:'rumor',importance:4,storyState:'active',characterIds:[],npcIds:[],faction:'',quest:''},null);
  mem.review(f.id,lead.id,lead.revision,'approve','Synthetic browser lead');
  const current=f.store.lookup('V09');current.routes=['Old Road'];f.repo.db.prepare('UPDATE geography_hexes SET public_data=? WHERE coordinate=?').run(JSON.stringify(current),'V09');
  const session=f.repo.get(f.id).session;session.locations=[{id:randomUUID(),name:'Known Cairn',hex:'V05',type:'Ruins',status:'Discovered',notes:'A recorded cairn at the trail junction.',discoveredOn:session.campaign.date,quarter:session.campaign.quarter,updatedAt:new Date().toISOString()}];
  f.repo.db.exec('BEGIN');writeStationarySession(f.repo,f.id,session);f.repo.db.exec('COMMIT');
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
      RAVENLAND_WORLD_CAMPAIGN: f.id,
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/encounter-runtime.mjs"))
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
    const {encounterHistory}=require('../src/server/gameplay/encounters/store.ts'),{considerEncounter}=require('../src/server/gameplay/encounters/director.ts');
    const baseline=structuredClone(f.repo.get(f.id).session),current=()=>f.repo.get(f.id).session;
    await page.goto(url+'/campaigns/'+f.id+'/play');
    let sent;page.on('request',r=>{if(r.url().endsWith('/api/gameplay/conversation')&&r.method()==='POST')sent=r.postDataJSON();});
    async function tell(text){const response=page.waitForResponse(r=>r.url().endsWith('/api/gameplay/conversation')&&r.request().method()==='POST');await page.getByLabel('Party declaration',{exact:true}).fill(text);await page.getByRole('button',{name:'Tell the GM',exact:true}).click();const r=await response;assert.equal(r.status(),200,await r.text());const api=await r.json();assert.equal(api.providerError,null);await until(async()=>await page.getByLabel('Party declaration',{exact:true}).inputValue()==='');return api;}
    await tell('Describe our surroundings.');assert.equal(encounterHistory(f.repo,f.id).length,0);
    // Controlled source selection in the same transaction used by committed gameplay;
    // actual hiking integration is separately tested with saved character-sheet rolls.
    let n=0;f.repo.db.exec('BEGIN IMMEDIATE');const selected=considerEncounter(f.repo,f.id,randomUUID(),'stationary',current(),current(),undefined,()=>[5,3][n++%2]);f.repo.db.exec('COMMIT');assert.equal(selected.entryNumber,7);
    const answer=await tell('Continue the scene.');assert.ok(answer.text.includes(selected.opening));assert.equal(encounterHistory(f.repo,f.id)[0].status,'presented');const replay=await gm.request.post(url+'/api/gameplay/conversation',{data:sent});assert.equal(replay.status(),200);assert.equal((await replay.json()).text,answer.text);assert.equal(encounterHistory(f.repo,f.id).length,1);assert.equal(readFileSync(log,'utf8').trim().split('\n').length,2);
    const diag=await gm.request.get(url+'/api/gameplay/encounters?'+new URLSearchParams({campaignId:f.id,actorId:f.actor}));assert.equal(diag.status(),200);const audit=await diag.json();assert.equal(audit.last.draws[0].d66,53);assert.equal(audit.last.entryNumber,7);assert.ok(audit.last.source.sha256);
    assert.equal((await player.request.get(url+'/api/gameplay/encounters?'+new URLSearchParams({campaignId:f.id,actorId:f.actor}))).status(),403);
    await page.reload();await page.getByText(selected.opening,{exact:false}).first().waitFor();
    await page.getByRole('button',{name:'Table GM',exact:true}).click();await page.getByText('Encounter pacing · Table GM',{exact:true}).click();await page.getByLabel('Pacing ruling reason').fill('Controlled optional pacing settings without a new draw.');await page.getByRole('button',{name:'Save pacing house rules',exact:true}).click();await page.getByText('Encounter pacing policy saved. No encounter was rolled.',{exact:true}).waitFor();
    await page.screenshot({path:path.join(out,'encounters-desktop.png'),fullPage:true});
    const mobile=await player.newPage();await mobile.goto(url+'/campaigns/'+f.id+'/play');await mobile.getByText(selected.opening,{exact:false}).first().waitFor();assert.equal(await mobile.getByText('Encounter pacing · Table GM',{exact:true}).count(),0);await mobile.screenshot({path:path.join(out,'encounters-mobile.png'),fullPage:true});await mobile.close();
    const history=encounterHistory(f.repo,f.id);await page.close();await stop();await start();page=await gm.newPage();await page.goto(url+'/campaigns/'+f.id+'/play');await page.getByText(selected.opening,{exact:false}).first().waitFor();assert.deepEqual(encounterHistory(f.repo,f.id),history);assert.equal(readFileSync(log,'utf8').trim().split('\n').length,2);
    for(const key of ['characters','dice','journal','locations','discoveries','campaign','environment'])assert.deepEqual(current()[key],baseline[key],key);assert.equal(f.repo.db.prepare('SELECT count(*) n FROM combat_encounters').get().n,0);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({controlledProvider:true,paidCalls:0,liveWindows:false,sourceEntry:7,d66:53,providerCalls:2,publicPresentation:true,privateDiagnostics:true,unauthorized403:true,refresh:true,restart:true,desktopMobile:true,noAutomaticStateEffects:true,artifacts:out}));
  }catch(e){console.error(logs.slice(-6500));throw e;}finally{await browser?.close();await stop();f.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

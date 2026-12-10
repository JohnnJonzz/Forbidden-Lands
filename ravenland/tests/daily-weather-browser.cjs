const { setup } = require("./conversational-journey-fixture.ts"),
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
        pathToFileURL(path.join(root, "tests/fixtures/daily-weather-runtime.mjs"))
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
  require('./fixtures/q32-clarification.ts').prepareQ32(f);
  const q=f.repo.get(f.id).session;q.campaign.terrain='Forest';q.campaign.location='Thornmere';f.repo.db.exec('BEGIN');writeStationarySession(f.repo,f.id,q);f.repo.db.exec('COMMIT');
  try {
    await start();
    browser=await chromium.launch({headless:true,executablePath:process.env.RAVENLAND_BROWSER_BINARY||(process.platform==='linux'&&existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--disable-dev-shm-usage']});
    const gm=await browser.newContext({extraHTTPHeaders:{Authorization:'Bearer '+gmToken},viewport:{width:1440,height:1000}}),player=await browser.newContext({extraHTTPHeaders:{Authorization:'Bearer '+playerToken},viewport:{width:390,height:844}});
    let page=await gm.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const baseline=structuredClone(f.repo.get(f.id).session),memories=mem.list(f.id,true),map=f.store.hexes(),edges=f.store.edges(),encounters=f.repo.db.prepare('SELECT count(*) n FROM combat_encounters').get().n;
    const current=()=>f.repo.get(f.id).session,weather=()=>current().environment?.weather.find(w=>w.id===current().environment.currentWeatherId),models=()=>existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
    await page.goto(url+'/campaigns/'+f.id+'/play');await page.getByText('Clear — synthetic starting weather',{exact:false}).first().waitFor();
    assert.equal(current().campaign.quarter,'Day');assert.equal(weather(),undefined);
    let sent;
    page.on('request',r=>{if(r.url().endsWith('/api/gameplay/conversation')&&r.method()==='POST')sent=r.postDataJSON();});
    async function tell(text){const response=page.waitForResponse(r=>r.url().endsWith('/api/gameplay/conversation')&&r.request().method()==='POST');await page.getByLabel('Party declaration',{exact:true}).fill(text);await page.getByRole('button',{name:'Tell the GM',exact:true}).click();const r=await response;assert.equal(r.status(),200,await r.text());const api=await r.json();assert.equal(api.providerError,null);await until(async()=>await page.getByLabel('Party declaration',{exact:true}).inputValue()==='');return api;}
    await tell('Describe the current conditions.');assert.equal(models().length,1);assert.equal(models()[0].weather.id,null);assert.equal(weather(),undefined);assert.equal(current().campaign.quarter,'Day');
    await page.getByRole('button',{name:'Table GM',exact:true}).click();await page.getByLabel('GM ruling reason').fill('Controlled normal clock passage in an isolated weather test.');
    for(const quarter of ['Evening','Night']){const response=page.waitForResponse(r=>r.url().endsWith('/api/gameplay/simple')&&r.request().method()==='POST');await page.getByRole('button',{name:'Advance Quarter-Day',exact:true}).click();assert.equal((await response).status(),200);await until(()=>current().campaign.quarter===quarter);await until(async()=>await page.getByRole('button',{name:'Advance Quarter-Day',exact:true}).isEnabled());assert.equal(weather(),undefined);}
    await page.getByRole('button',{name:'Conversation',exact:true}).click();
    const morning=await tell('We sleep until morning.'),receipt=sent,w=structuredClone(weather());
    assert.equal(current().campaign.quarter,'Morning');assert.equal(current().campaign.date,'2nd Springrise, 1165');assert.equal(current().environment.weather.length,1);assert.equal(w.provenance,'reviewed_campaign_protocol');assert.ok(w.wind&&w.precipitation&&w.temperature);assert.equal(models().length,2);assert.equal(models()[1].weather.id,w.id);assert.equal(models()[1].timeTransition.committed,true);assert.ok(models().every(m=>m.guidance));
    await page.locator('.phase72-scene').getByText(w.description,{exact:false}).waitFor();
    const repeated=await gm.request.post(url+'/api/gameplay/conversation',{data:receipt});assert.equal(repeated.status(),200);assert.equal((await repeated.json()).text,morning.text);assert.equal(models().length,2);assert.deepEqual(weather(),w);
    await page.reload();await page.locator('.phase72-scene').getByText(w.description,{exact:false}).waitFor();assert.deepEqual(weather(),w);
    const unauthorized=await player.request.post(url+'/api/gameplay/weather',{data:{campaignId:f.id,actorId:f.actor,revision:f.repo.get(f.id).revision,requestId:randomUUID(),operation:'manual-weather',description:'Unauthorized storm',reason:'This ordinary player must not change weather.',confirmed:true}});assert.ok([400,403].includes(unauthorized.status()));assert.deepEqual(weather(),w);
    const legacy=await gm.request.post(url+'/api/gameplay/weather',{data:{campaignId:f.id,actorId:f.actor,revision:f.repo.get(f.id).revision,requestId:randomUUID(),operation:'review-transition',reason:'Legacy activity workflow must remain disabled.',confirmed:true}});assert.equal(legacy.status(),400);
    await page.getByRole('button',{name:'Table GM',exact:true}).click();await page.getByText('Weather · Table GM',{exact:true}).click();await page.getByLabel('Environment review reason').fill('The Table GM establishes these selected conditions for today.');await page.getByText('Confirm current weather · Table GM',{exact:true}).click();await page.getByLabel('Established weather description').fill('Fixture mist · Cool · Breeze');await page.getByLabel('Wind, if established').fill('Breeze');await page.getByLabel('Precipitation, if established').fill('Mist');await page.getByLabel('Temperature, if established').fill('Cool');
    const manualResponse=page.waitForResponse(r=>r.url().endsWith('/api/gameplay/weather')&&r.request().method()==='POST');await page.getByRole('button',{name:'Confirm established weather',exact:true}).click();const mr=await manualResponse;assert.equal(mr.status(),200,await mr.text());const manual=structuredClone(weather());assert.equal(manual.provenance,'table_gm_manual');assert.equal(manual.wind,'Breeze');assert.equal(manual.precipitation,'Mist');assert.equal(manual.temperature,'Cool');assert.equal(current().environment.weather.length,2);
    await page.reload();await page.locator('.phase72-scene').getByText(manual.description,{exact:false}).waitFor();await tell('Describe our current conditions.');assert.equal(models().length,3);assert.equal(models()[2].weather.id,manual.id);assert.ok(models()[2].weather.changesToday.some(old=>old.id===w.id));assert.deepEqual(weather(),manual);
    await page.screenshot({path:path.join(out,'daily-weather-desktop.png'),fullPage:true});
    const mobile=await player.newPage();await mobile.goto(url+'/campaigns/'+f.id+'/play');await mobile.locator('.phase72-scene').getByText(manual.description,{exact:false}).waitFor();await mobile.screenshot({path:path.join(out,'daily-weather-mobile.png'),fullPage:true});await mobile.close();
    await page.close();await stop();await start();page=await gm.newPage();await page.goto(url+'/campaigns/'+f.id+'/play');await page.locator('.phase72-scene').getByText(manual.description,{exact:false}).waitFor();assert.deepEqual(weather(),manual);assert.equal(models().length,3);
    for(const key of ['characters','dice','journal','locations','discoveries'])assert.deepEqual(current()[key],baseline[key],key);assert.equal(current().campaign.hex,'Q32');assert.deepEqual(current().messages.slice(0,baseline.messages.length),baseline.messages);assert.deepEqual(mem.list(f.id,true),memories);assert.deepEqual(f.store.hexes(),map);assert.deepEqual(f.store.edges(),edges);assert.equal(f.repo.db.prepare('SELECT count(*) n FROM combat_encounters').get().n,encounters);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({controlledProvider:true,liveWindows:false,paidCalls:0,preserveQ32Day:true,firstAutomaticMorning:true,weatherReceipts:2,legacyHistoryNotFabricated:true,noMandatoryUI:true,manualWeatherUI:true,manualAuth:true,legacyRestrictions:true,context:true,currentScene:true,refresh:true,restart:true,mobile:true,oneCallPerConversation:true,providerCalls:models().length,noEncounters:true,preservedCharactersMapDiceJournalMemory:true,artifacts:out}));
  }catch(e){console.error(logs.slice(-6500));throw e;}finally{await browser?.close();await stop();f.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

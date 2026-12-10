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
        pathToFileURL(path.join(root, "tests/fixtures/geographic-provenance-runtime.mjs"))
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
  if (exactQ32) require('./fixtures/q32-clarification.ts').prepareQ32(f);
  try {
    await start();
    browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.RAVENLAND_BROWSER_BINARY ||
        (process.platform === "linux" && existsSync("/usr/bin/chromium")
          ? "/usr/bin/chromium"
          : undefined),
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const gm = await browser.newContext({
        extraHTTPHeaders: { Authorization: "Bearer " + gmToken },
        viewport: { width: 1440, height: 1000 },
      }),
      player = await browser.newContext({
        extraHTTPHeaders: { Authorization: "Bearer " + playerToken },
        viewport: { width: 390, height: 844 },
      });
    let page = await gm.newPage(),
      reader = await player.newPage();
    const errors = [];
    for (const p of [page, reader])
      p.on("pageerror", (e) => errors.push(e.message));
    const {ImageLibrary}=require("../src/server/images/library.ts"),sharp=require("sharp");
    const art=await new ImageLibrary(f.repo,f.p.images).upload(f.id,{bytes:await sharp({create:{width:12,height:12,channels:3,background:'#334455'}}).png().toBuffer(),type:'image/png',name:'Dark Forest scenery'},'Terrain');
    const before=structuredClone(f.repo.get(f.id).session);
    const models=()=>existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
    if (exactQ32) {
      const {liveQuestion}=require('./fixtures/q32-clarification.ts');
      const baseline=structuredClone(f.repo.get(f.id).session), map=f.store.hexes(), edges=f.store.edges(), memories=mem.list(f.id,true);
      const command={...f.command(liveQuestion),type:"declare",campaignRevision:f.repo.get(f.id).revision,activityRevision:null};
      const response=await player.request.post(url+'/api/gameplay/conversation',{data:command});
      assert.equal(response.status(),200,await response.text());const api=await response.json();
      assert.equal(api.status,'planned');assert.equal(api.providerError,null);assert.equal(models().length,1);
      assert.match(api.text,/cannot verify the creek in the available map records/);assert.match(api.text,/cannot verify earlier NPC testimony/);assert.match(api.text,/earlier GM narration/);assert.match(api.text,/remains possible as a GM-created local feature/);
      assert.ok(!JSON.stringify(api).includes('presentationRecoveryDiagnostics'));
      const row=f.repo.db.prepare('SELECT * FROM phase7_shared_batches WHERE id=?').get(command.operationId),packet=JSON.parse(row.packet_json);
      assert.equal(row.status,'provider_error');assert.equal(row.model_calls,1);assert.equal(packet.providerError.code,'geography_disclosure_conflict');assert.equal(packet.providerDiagnostics.httpStatus,200);assert.equal(packet.providerDiagnostics.status,'failed');assert.equal(packet.geographicValidation.result,'rejected');
      assert.equal(packet.presentationRecoveryDiagnostics.version,'geographic-clarification-v2');assert.deepEqual(packet.presentationRecoveryDiagnostics.blockedBy,[]);
      for(const [name,passed] of Object.entries(packet.presentationRecoveryDiagnostics.checks)) assert.equal(passed,true,name);
      const evidence=packet.geographicValidation.sourceProjection.mapContext.known.sourceEvidence;
      assert.equal(evidence.length,1);assert.deepEqual(evidence[0].mapped,[]);assert.deepEqual(evidence[0].npcDialogue,[]);assert.equal(evidence[0].priorNarration.length,3);
      const diagnosticUrl=url+'/api/gameplay/geographic-diagnostics?'+new URLSearchParams({campaignId:f.id,query:'creek',hex:'Q32',npc:'Elda',turn:command.operationId});
      assert.equal((await player.request.get(diagnosticUrl)).status(),403);
      const diagnostic=await gm.request.get(diagnosticUrl);assert.equal(diagnostic.status(),200);const report=await diagnostic.json();
      assert.deepEqual(report.selectedTurn.presentationRecoveryDiagnostics,packet.presentationRecoveryDiagnostics);assert.equal(report.selectedTurn.providerError.code,'geography_disclosure_conflict');
      const replay=await player.request.post(url+'/api/gameplay/conversation',{data:command});assert.equal(replay.status(),200);const repeated=await replay.json();assert.equal(repeated.text,api.text);assert.equal(repeated.providerError,null);assert.equal(models().length,1);
      await page.goto(url+'/campaigns/'+f.id+'/play');await page.getByText(api.text,{exact:true}).first().waitFor();
      await page.reload();await page.getByText(api.text,{exact:true}).first().waitFor();
      await page.close();await reader.close();await stop();await start();page=await gm.newPage();
      await page.goto(url+'/campaigns/'+f.id+'/play');await page.getByText(api.text,{exact:true}).first().waitFor();
      for(const key of ['campaign','characters','dice','locations','discoveries','environment','journey','journal']) assert.deepEqual(f.repo.get(f.id).session[key],baseline[key],key);
      assert.deepEqual(f.repo.get(f.id).session.messages.slice(0,baseline.messages.length),baseline.messages);
      assert.deepEqual(mem.list(f.id,true),memories);assert.deepEqual(f.store.hexes(),map);assert.deepEqual(f.store.edges(),edges);assert.equal(models().length,1);assert.deepEqual(errors,[]);
      console.log(JSON.stringify({exactLiveQuestion:true,diagnosticEvidenceShape:true,controlledProvider:true,liveWindows:false,paidCalls:0,http200ProviderReplyRejected:true,receiptRejected:true,playerApiRecovered:true,gmOnlyRecoveryDiagnostics:true,replay:true,refresh:true,restart:true,unchangedGameplay:true,providerCalls:models().length}));
      return;
    }
    await page.goto(url+'/campaigns/'+f.id+'/play');
    await page.getByRole('button',{name:'Tell the GM',exact:true}).waitFor();
    let sent;
    page.on('request',r=>{if(r.url().endsWith('/api/gameplay/conversation')&&r.method()==='POST')sent=r.postDataJSON();});
    async function tell(text,failed=false){const response=page.waitForResponse(r=>r.url().endsWith('/api/gameplay/conversation')&&r.request().method()==='POST');await page.getByLabel('Party declaration',{exact:true}).fill(text);await page.getByRole('button',{name:'Tell the GM',exact:true}).click();const reply=await response;assert.equal(reply.status(),200,await reply.text());if(!failed)await until(async()=>await page.getByLabel('Party declaration',{exact:true}).inputValue()==='');}
    const {SqliteMemoryRepository}=require('../src/server/ai/memory.ts');
    const features=()=>new SqliteMemoryRepository(f.repo).list(f.id,true).filter(m=>m.geography);
    const mapBefore=JSON.stringify(f.store.hexes()),edgesBefore=JSON.stringify(f.store.edges());
    await tell('Investigate the local creek through natural conversation.');assert.equal(models().length,1);assert.equal(features().length,1);const feature=features()[0];assert.equal(feature.geography.origin,'gm-created');assert.equal(feature.geography.precision,'hex');assert.deepEqual(feature.hexIds,['V09']);
    assert.equal(f.repo.get(f.id).session.journal.length,1);assert.deepEqual(f.repo.get(f.id).session.journal[0].knowledge.memoryIds,[feature.id]);
    await tell('Was the creek on the map or previously described by an NPC?');assert.equal(models().length,2);assert.equal(models()[1].origin,'gm-created');assert.equal(models()[1].sourceEvidence.find(e=>e.feature==='creek').mapped.length,0);assert.equal(models()[1].sourceEvidence.find(e=>e.feature==='creek').npcDialogue.length,0);
    await page.getByText(/not confirmed as a printed waterway/).first().waitFor();
    await tell('Revisit the creek and examine its bank.');assert.equal(models().length,3);assert.equal(features().length,1);assert.deepEqual(features()[0],feature);assert.equal(f.repo.get(f.id).session.journal.length,1);
    await page.reload();await page.getByRole('button',{name:'Tell the GM',exact:true}).waitFor();await page.getByText(/recognize the Split Pine creek/).first().waitFor();
    await reader.goto(url+'/campaigns/'+f.id+'/play');await reader.getByRole('button',{name:'Tell the GM',exact:true}).waitFor();
    await page.screenshot({path:path.join(out,'provenance-desktop.png'),fullPage:true});await reader.screenshot({path:path.join(out,'provenance-mobile.png'),fullPage:true});
    await page.close();await reader.close();await stop();await start();page=await gm.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(url+'/campaigns/'+f.id+'/play');await page.getByRole('button',{name:'Tell the GM',exact:true}).waitFor();
    await tell('Explain the creek origin after restart.');assert.equal(models().length,4);assert.equal(models()[3].featureId,feature.id);assert.equal(models()[3].introduction,feature.geography.introduction.messageId);
    await tell('Was the creek mapped, mentioned by Elda, or introduced during narration?');
    await page.getByText(/I cannot verify the creek in the available map records/).first().waitFor();
    assert.equal(models().length,5);
    await tell('Unsupported assertion test.',true);assert.equal(models().length,6);await page.getByText(/not verified by an actual map record/).first().waitFor();
    const diagnosticUrl=url+'/api/gameplay/geographic-diagnostics?'+new URLSearchParams({campaignId:f.id,query:'creek',hex:'V09',npc:'Elda'});
    const forbidden=await player.request.get(diagnosticUrl);assert.equal(forbidden.status(),403);
    const diagnostic=await gm.request.get(diagnosticUrl);assert.equal(diagnostic.status(),200);assert.equal(diagnostic.headers()['cache-control'],'no-store');
    const report=await diagnostic.json(),audit=report.selectedTurn.geographicValidation;
    assert.equal(report.readOnly,true);assert.equal(report.runtime.loadedValidatorVersion,'geographic-attribution-v2');assert.equal(audit.invoked,true);assert.equal(audit.result,'rejected');assert.equal(audit.metadataClaims,null);assert.deepEqual(audit.sourceProjection.mapContext.known.sourceEvidence,models().at(-1).sourceEvidence);assert.ok(!JSON.stringify(audit.sourceProjection).includes('privateNPCContext'));assert.equal(models().length,6);
    const session=f.repo.get(f.id).session;assert.deepEqual(features()[0],feature);assert.equal(features().length,1);assert.equal(session.journal.length,1);assert.deepEqual(session.campaign,before.campaign);assert.deepEqual(session.characters,before.characters);assert.deepEqual(session.locations,before.locations);assert.deepEqual(session.discoveries,before.discoveries);assert.equal(JSON.stringify(f.store.hexes()),mapBefore);assert.equal(JSON.stringify(f.store.edges()),edgesBefore);assert.ok(models().every(m=>m.guidance&&m.bytes<=18432));assert.deepEqual(errors,[]);
    console.log(JSON.stringify({controlledProvider:true,liveProvider:false,nativeWindows:false,minorFeature:true,originalSource:true,sourceExplanation:true,falseMapAttributionRejected:true,exactReportedProse:true,readOnlyDiagnostic:true,gmOnlyDiagnostic:true,liveValidatorMarker:true,refresh:true,restart:true,mobile:true,oneMemory:true,oneJournal:true,noMapOrClockMutation:true,oneCallPerMessage:true,providerCalls:models().length}));
  } catch (e) {
    console.error(logs.slice(-7000));
    throw e;
  } finally {
    await browser?.close();
    await stop();
    f.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

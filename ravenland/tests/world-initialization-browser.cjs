const { worldFixture } = require("./world-initialization-fixture.ts"),
  { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { readFileSync, existsSync, mkdirSync } = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  { randomUUID, createHash } = require("node:crypto"),
  net = require("node:net");
(async () => {
  const f = await worldFixture(process.env.RAVENLAND_REAL_MAP_DATABASE);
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
        pathToFileURL(path.join(root, "tests/fixtures/world-initialization-runtime.mjs"))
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
    const {ImageLibrary}=require("../src/server/images/library.ts"),sharp=require("sharp"),{CompendiumStore}=require("../src/server/compendium/store.ts");
    const imageLibrary=new ImageLibrary(f.repo,f.p.images);
    const image=await imageLibrary.upload(f.id,{bytes:await sharp({create:{width:24,height:24,channels:3,background:"#556644"}}).png().toBuffer(),type:"image/png",name:"Existing test portrait"});
    const rose=f.repo.get(f.id).session.characters.find(c=>c.name.includes("Rose"));
    imageLibrary.assign({campaignId:f.id,characterId:rose.id,imageId:image.id,expectedImageId:null});
    const rule=new CompendiumStore(f.repo).save(f.id,{title:"Retained world-test reference",topic:"Other",documentType:"Official Rules Summary",visibility:"Player Visible",body:"# Synthetic existing reference\n\nKeep this restored library reference intact.",sourceReference:"Synthetic test fixture",overrideScope:""});
    const before=structuredClone(f.repo.get(f.id).session);
    const protectedRows=()=>Object.fromEntries(f.repo.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>String(r.name)).filter(n=>/^(source_.*|curated_.*|campaign_sourcebooks|campaign_curated_rules|image_assets|campaign_images|geography_.*)$/.test(n)).map(n=>[n,createHash("sha256").update(JSON.stringify(f.repo.db.prepare(`SELECT * FROM "${n}"`).all())).digest("hex")]));
    const protectedBefore=protectedRows();
    const models=()=>existsSync(log)?readFileSync(log,"utf8").trim().split("\n").filter(Boolean).map(JSON.parse):[];
    const declarations=[];
    page.on("request",r=>{if(r.url().endsWith("/api/gameplay/conversation")&&r.method()==="POST")declarations.push(r.postDataJSON());});
    await page.goto(url+"/campaigns/"+f.id+"/play");
    await page.getByRole("button",{name:"Tell the GM",exact:true}).waitFor();
    for(const label of ["Optional activity planner","Complete Quarter-Day","Reconcile saved Food and Water receipts"])assert.equal(await page.getByText(label,{exact:true}).count(),0);
    async function tell(text,phrase){
      await page.getByLabel("Party declaration",{exact:true}).fill(text);
      const response=page.waitForResponse(r=>r.url().endsWith("/api/gameplay/conversation")&&r.request().method()==="POST");
      await page.getByRole("button",{name:"Tell the GM",exact:true}).click();
      const r=await response;assert.equal(r.status(),200,await r.text());
      await page.locator(".phase7-conversation").getByText(phrase,{exact:false}).last().waitFor();
      await until(async()=>await page.getByLabel("Party declaration",{exact:true}).inputValue()==="");
    }
    await tell("Can you start us on a new adventure, at a random village?","smoke seeps from the locked storehouse");
    assert.equal(models().length,1);assert.equal(models()[0].worldCommitted,true);assert.equal(models()[0].systemHasOpening,true);
    const settled=f.repo.get(f.id).session, village=settled.locations.find(l=>l.hex===settled.campaign.hex&&l.type==="Village");assert.ok(village);
    assert.notEqual(village.hex,before.campaign.hex);
    assert.equal(settled.campaign.location,village.name);
    await page.locator(".phase72-scene").getByText(village.name+" · "+village.hex,{exact:false}).waitFor();
    const original=declarations[0];
    const repeated=await gm.request.post(url+"/api/gameplay/conversation",{data:original});assert.equal(repeated.status(),200);assert.equal(models().length,1);
    assert.equal(f.repo.get(f.id).session.locations.length,settled.locations.length);
    const npc=models()[0].npc;
    await tell("I ask "+npc+" what happened at the bell.","the bell was cut before the smoke appeared");
    assert.equal(models().length,2);assert.equal(models()[1].npc,npc);assert.equal(models()[1].hex,village.hex);
    await page.getByRole("button",{name:"Map",exact:true}).click();
    const mapResponse=await gm.request.get(url+"/api/map?campaignId="+f.id);assert.equal(mapResponse.status(),200);const map=await mapResponse.json();
    assert.ok(map.locations.some(l=>l.id===village.id));
    assert.ok(map.hexes.some(h=>h.coordinate===village.hex&&h.terrain===settled.campaign.terrain));
    await page.getByText("Party location: "+village.hex,{exact:false}).waitFor();
    if(map.calibration?.verified&&map.image){await page.locator("svg title").filter({hasText:"Party at "+village.hex}).waitFor({state:"attached"});}
    await page.reload();await page.locator(".phase72-scene").getByText(village.name+" · "+village.hex,{exact:false}).waitFor();
    const denied=await player.request.post(url+"/api/gameplay/conversation",{data:{...original,operationId:randomUUID(),campaignRevision:f.repo.get(f.id).revision}});assert.equal(denied.status(),403);assert.equal(models().length,2);assert.equal(f.repo.get(f.id).session.campaign.hex,village.hex);
    await stop();await start();
    page=await gm.newPage();await page.goto(url+"/campaigns/"+f.id+"/play");
    await page.locator(".phase72-scene").getByText(village.name+" · "+village.hex,{exact:false}).waitFor();
    // Use a persistent named settlement without creating another village.
    await tell("Start us at an existing village called "+village.name+".","smoke seeps from the locked storehouse");
    assert.equal(f.repo.get(f.id).session.locations.length,settled.locations.length);
    await tell("Start us in random wilderness.","Fresh bootprints stop beside a toppled boundary stone");
    const wilderness=f.repo.get(f.id).session.campaign.hex;assert.notEqual(wilderness,village.hex);
    await tell("Introduce a new village without moving the party.","the party remains at "+wilderness);
    assert.equal(f.repo.get(f.id).session.campaign.hex,wilderness);assert.equal(models().length,5);
    const rumor=f.repo.get(f.id).session.locations.find(l=>l.status==="Rumored");assert.ok(rumor);
    await page.getByLabel("Party declaration",{exact:true}).fill("Start us at a random village. [fail-provider]");
    const failedResponse=page.waitForResponse(r=>r.url().endsWith("/api/gameplay/conversation")&&r.request().method()==="POST");
    await page.getByRole("button",{name:"Tell the GM",exact:true}).click();const failed=await failedResponse;assert.equal(failed.status(),200);
    const failedData=await failed.json();assert.equal(failedData.worldTransition.status,"committed");
    await page.getByRole("alert").filter({hasText:/Adventure established at.*Narration failed/}).waitFor();
    const committedFailure=f.repo.get(f.id).session;assert.equal(models().length,6);
    const failedRetry=page.waitForResponse(r=>r.url().endsWith("/api/gameplay/conversation")&&r.request().method()==="POST");
    await page.getByRole("button",{name:"Tell the GM",exact:true}).click();assert.equal((await failedRetry).status(),200);
    assert.equal(models().length,6);assert.equal(f.repo.get(f.id).session.locations.length,committedFailure.locations.length);assert.equal(f.repo.get(f.id).session.campaign.hex,committedFailure.campaign.hex);
    const s=f.repo.get(f.id).session;
    assert.deepEqual(s.characters,before.characters);assert.deepEqual(s.journal,before.journal);assert.deepEqual(s.dice,before.dice);assert.deepEqual(s.calendarState,before.calendarState);assert.deepEqual(s.campsites,before.campsites);
    assert.equal(s.campaign.date,before.campaign.date);assert.equal(s.campaign.quarter,before.campaign.quarter);assert.equal(s.campaign.weather,before.campaign.weather);
    assert.deepEqual(protectedRows(),protectedBefore);
    await page.getByRole("button",{name:"Rules Library",exact:true}).click();
    await page.locator('[data-document-id="'+rule.id+'"] .rule-result-title').click();await page.locator(".rules-reader").getByText(/Keep this restored library reference/).waitFor();
    assert.equal(f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_activities").get().n,0);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({controlledProvider:true,liveProvider:false,actualInstalledMap:!!process.env.RAVENLAND_REAL_MAP_DATABASE,originalGuideTables:true,atomicPlacement:true,sceneAndMap:true,npcContinuity:true,replay:true,restart:true,existingVillage:true,wilderness:true,introductionWithoutMove:true,authorizedOnly:true,singleCallPerTurn:true,providerCalls:models().length,providerFailureRetryPreservesPlacement:true,charactersPortraitsImagesRulesAndClockPreserved:true}));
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

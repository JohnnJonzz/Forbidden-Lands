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
        pathToFileURL(path.join(root, "tests/fixtures/living-world-runtime.mjs"))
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
    const library=new ImageLibrary(f.repo,f.p.images);let color=0;
    async function asset(name,category){return library.upload(f.id,{bytes:await sharp({create:{width:24,height:24,channels:3,background:{r:40+color++*20,g:90,b:80}}}).png().toBuffer(),type:"image/png",name},category);}
    const portrait=await asset("Elderly human woman portrait","NPC"),wrong=await asset("Young human man portrait","NPC"),forest=await asset("Dense dark forest trail","Terrain"),hills=await asset("Rocky hills ridges","Terrain");
    const rule=new CompendiumStore(f.repo).save(f.id,{title:"Retained living-world reference",topic:"Other",documentType:"Official Rules Summary",visibility:"Player Visible",body:"# Existing reference\n\nRetain this recovered reference.",sourceReference:"Synthetic fixture",overrideScope:""});
    const before=structuredClone(f.repo.get(f.id).session),assetsBefore=library.list(f.id);
    const models=()=>existsSync(log)?readFileSync(log,"utf8").trim().split("\n").filter(Boolean).map(JSON.parse):[];
    await page.goto(url+"/campaigns/"+f.id+"/play");
    await page.getByRole("button",{name:"Tell the GM",exact:true}).waitFor();
    async function tell(text,phrase){const response=page.waitForResponse(r=>r.url().endsWith("/api/gameplay/conversation")&&r.request().method()==="POST");await page.getByLabel("Party declaration",{exact:true}).fill(text);await page.getByRole("button",{name:"Tell the GM",exact:true}).click();const r=await response;assert.equal(r.status(),200,await r.text());await page.locator(".phase7-conversation").getByText(phrase,{exact:false}).last().waitFor();await until(async()=>await page.getByLabel("Party declaration",{exact:true}).inputValue()==="");}
    await tell("Rose approaches the older woman at the altar.","broken stone bridge");
    assert.equal(models().length,1);assert.equal(models()[0].hasLivingGuidance,true);
    let session=f.repo.get(f.id).session;const appearance=session.messages.at(-1);assert.equal(appearance.sceneImageId,portrait.id);assert.equal(appearance.visual.kind,"npc");const entity=appearance.visual.subjectId;
    await page.getByAltText("Elda",{exact:true}).waitFor();assert.equal(await page.locator('img[src*="'+wrong.id+'"]').count(),0);
    assert.equal(session.journal.length,1);assert.match(session.journal[0].text,/claims/);
    await tell("Elda, what do you know about the bridge?","not what lies beyond the northern stream");
    assert.equal(f.repo.get(f.id).session.messages.at(-1).sceneImageId,undefined);assert.equal(await page.getByAltText("Elda",{exact:true}).count(),1);
    await stop();await start();page=await gm.newPage();await page.goto(url+"/campaigns/"+f.id+"/play");
    await tell("Remind me what Elda told Rose.","not what lies beyond the northern stream");
    assert.equal(models().at(-1).entityId,entity);assert.equal(models().at(-1).recallsBridge,true);assert.equal(f.repo.get(f.id).session.journal.length,1);
    await page.getByRole("button",{name:"Image Library",exact:true}).click();
    const manualCard=page.locator("article.library-image").filter({hasText:wrong.name});await manualCard.getByRole("button",{name:"Show scene image",exact:true}).click();
    await until(()=>[...f.repo.get(f.id).session.messages].reverse().find(m=>m.visual?.origin==='manual')?.sceneImageId===wrong.id);
    await page.getByRole("button",{name:"Conversation",exact:true}).click();await tell("Elda continues quietly.","not what lies beyond the northern stream");assert.equal(f.repo.get(f.id).session.messages.at(-1).sceneImageId,undefined);
    await page.getByRole("button",{name:"Image Library",exact:true}).click();await page.getByRole("button",{name:"Clear scene image",exact:true}).click();await until(()=>!![...f.repo.get(f.id).session.messages].reverse().find(m=>m.visual?.origin==='manual'&&!m.sceneImageId));
    await page.getByRole("button",{name:"Conversation",exact:true}).click();
    const {simpleAction}=require("../src/server/gameplay/simple-actions.ts"),{SqliteMapStore}=require("../src/server/map/store.ts");
    const target=new SqliteMapStore(f.repo).hexes().find(h=>h.terrain==='Hills'&&/^[A-Z]{1,2}\d{2}$/.test(h.coordinate));assert.ok(target);
    const current=f.repo.get(f.id);simpleAction(f.repo,{campaignId:f.id,actorId:f.actor,runId:f.command('x').runId,operationId:randomUUID(),operation:'move',revision:current.revision,reason:'Existing Table GM placement for visual acceptance.',hex:target.coordinate},{playerId:'library-gm',grants:[{campaignId:f.id,characterIds:[f.actor]}]},f.file);
    await page.reload();await tell("Describe our present terrain.","Fresh tracks cross the slope");assert.equal(f.repo.get(f.id).session.messages.at(-1).sceneImageId,hills.id);
    const imageResponse=await fetch(url+'/api/images/'+portrait.id+'?campaignId='+f.id);assert.equal(imageResponse.status,404);
    const foreign=await gm.request.get(url+'/api/images/'+portrait.id+'?campaignId='+f.old.id);assert.equal(foreign.status(),404);
    session=f.repo.get(f.id).session;assert.deepEqual(session.characters,before.characters);assert.deepEqual(session.dice,before.dice);assert.equal(session.campaign.date,before.campaign.date);assert.equal(session.campaign.quarter,before.campaign.quarter);assert.equal(session.journal.length,1);assert.deepEqual(library.list(f.id),assetsBefore);
    await page.getByRole("button",{name:"Rules Library",exact:true}).click();await page.locator('[data-document-id="'+rule.id+'"] .rule-result-title').click();await page.locator(".rules-reader").getByText(/Retain this recovered reference/).waitFor();
    assert.equal(f.repo.db.prepare('SELECT COUNT(*) n FROM phase7_activities').get().n,0);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({controlledProvider:true,liveProvider:false,npcPortrait:true,stableIdentity:true,noDuplicateImages:true,manualPrecedence:true,manualClear:true,terrainFromActualMap:true,journalAutomatic:true,journalRestart:true,oneCallPerMessage:true,providerCalls:models().length,assetScope:true,rulesAndMechanicsPreserved:true}));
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

const { recoveryFixture } = require("./library-recovery-fixture.ts"),
  {
    previewRecovery,
    importRecovery,
  } = require("../src/server/library-recovery/recovery.ts"),
  { pdf } = require("./fixtures/sourcebook-pdf.cjs"),
  { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { readFileSync, existsSync, mkdirSync } = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  { randomUUID, createHash } = require("node:crypto"),
  net = require("node:net");
(async () => {
  const f = await recoveryFixture(),
    plan = previewRecovery({ ...f.options, activateHouseRules: true });
  await importRecovery(plan, plan.reviewHash, await f.backup());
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
        playerId: "library-reader",
        tokenHash: createHash("sha256").update(playerToken).digest("hex"),
        grants: [{ campaignId: f.id, characterIds: ["nerys"] }],
      },
    ];
  f.repo.db
    .prepare("INSERT INTO table_gm_settings VALUES (?,?,?,?,?)")
    .run(f.id, "library-gm", 1, "test-controller", new Date().toISOString());
  const gmNonOwnerToken=randomUUID()+randomUUID();
  grants.push({playerId:"library-gm",tokenHash:createHash("sha256").update(gmNonOwnerToken).digest("hex"),grants:[{campaignId:f.id,characterIds:["nerys"]}]});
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
      RAVENLAND_LIBRARY_MODEL_LOG: log,
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/library-gm-runtime.mjs"))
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
    const sharp=require("sharp"),{ImageLibrary}=require("../src/server/images/library.ts");
    const library=new ImageLibrary(f.repo,f.p.images);
    const bytes=await sharp({create:{width:32,height:32,channels:3,background:"#774455"}}).png().toBuffer();
    const first=await library.upload(f.id,{bytes,type:"image/png",name:"Rose existing portrait"},"Player Character");
    const bytes2=await sharp({create:{width:32,height:32,channels:3,background:"#447755"}}).png().toBuffer();
    const second=await library.upload(f.id,{bytes:bytes2,type:"image/png",name:"Rose replacement portrait"},"Player Character");
    const rose=f.repo.get(f.id).session.characters.find(c=>c.name.includes("Rose"));assert.ok(rose);
    const existing=f.repo.get(f.id).session;
    existing.messages.push({id:randomUUID(),role:"player",author:"Sandbox player",text:"Retain this existing camp conversation."});
    existing.journal.push({id:randomUUID(),title:"Existing sandbox Journal",text:"Retain the previously recorded day."});
    const {writeStationarySession}=require("../src/server/gameplay/completion.ts");
    f.repo.db.exec("BEGIN");writeStationarySession(f.repo,f.id,existing);f.repo.db.exec("COMMIT");
    const protectedRows=()=>Object.fromEntries(f.repo.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>String(r.name)).filter(n=>/^(source_.*|curated_.*|campaign_sourcebooks|campaign_curated_rules|campaign_memories|memory_history|geography_.*|phase7_.*)$/.test(n)).map(n=>[n,createHash("sha256").update(JSON.stringify(f.repo.db.prepare(`SELECT * FROM "${n}"`).all())).digest("hex")]));
    const count=library.list(f.id).length;
    const endpoint=url+"/api/portraits", payload=(imageId,expectedImageId=null)=>({campaignId:f.id,characterId:rose.id,imageId,expectedImageId});
    const saved=()=>f.repo.get(f.id).session.characters.find(c=>c.id===rose.id).portraitId??null;
    await page.goto(url+"/campaigns/"+f.id+"/play");
    await page.getByRole("button",{name:"Characters",exact:true}).click();
    const [sheetPage]=await Promise.all([page.waitForEvent("popup"),page.getByRole("heading",{name:"Characters",exact:true}).locator("..").getByRole("button",{name:"Open "+rose.name+" character sheet",exact:true}).click()]);
    const frame=sheetPage.frameLocator("iframe.sheet-frame");
    await frame.locator(".portrait-frame").waitFor();
    const before=structuredClone(f.repo.get(f.id).session),protectedBefore=protectedRows();
    async function openPortrait(){await frame.locator(".portrait-frame").click();await sheetPage.getByRole("dialog").waitFor();}
    async function select(name){await sheetPage.getByRole("button",{name:"Choose from Image Library",exact:true}).click();await sheetPage.getByRole("button",{name:"Choose "+name,exact:true}).click();}
    async function confirm(id){const response=sheetPage.waitForResponse(r=>r.url()===endpoint&&r.request().method()==="PATCH");await sheetPage.getByRole("button",{name:"Confirm Portrait",exact:true}).click();assert.equal((await response).status(),200);await until(()=>saved()===id);await sheetPage.getByRole("dialog").waitFor({state:"hidden"});await until(async()=> (await frame.locator(".portrait-frame img").getAttribute("src"))?.includes(id));}
    await openPortrait();await select(first.name);await confirm(first.id);
    assert.equal(library.list(f.id).length,count);
    await sheetPage.reload();await until(async()=> (await frame.locator(".portrait-frame img").getAttribute("src"))?.includes(first.id));
    await openPortrait();await select(second.name);await confirm(second.id);
    // Real failed save remains visible and does not replace the current portrait.
    await openPortrait();await select(first.name);
    const originalAssign=await gm.request.patch(endpoint,{data:payload(first.id,second.id)});assert.equal(originalAssign.status(),200);
    await sheetPage.getByRole("button",{name:"Confirm Portrait",exact:true}).click();
    // Same-target retries are intentionally idempotent; force a genuine stale replacement.
    await sheetPage.getByRole("dialog").waitFor({state:"hidden"});
    await openPortrait();await select(second.name);
    assert.equal((await gm.request.patch(endpoint,{data:payload(null,first.id)})).status(),200);
    await sheetPage.getByRole("button",{name:"Confirm Portrait",exact:true}).click();
    await sheetPage.getByRole("alert").filter({hasText:"Portrait changed in another window"}).waitFor();
    assert.equal(saved(),null);
    sheetPage.on("dialog",d=>d.accept());await sheetPage.getByRole("button",{name:"Cancel",exact:true}).click();
    await sheetPage.reload();await openPortrait();
    await sheetPage.getByLabel("Upload portrait image",{exact:true}).setInputFiles({name:"Rose uploaded.png",mimeType:"image/png",buffer:bytes2});
    await confirm(second.id);assert.equal(library.list(f.id).length,count); // canonical hash reuse
    const thirdBytes=await sharp({create:{width:32,height:32,channels:3,background:"#5566aa"}}).png().toBuffer();
    const thirdId=createHash("sha256").update(thirdBytes).digest("hex");
    await openPortrait();await sheetPage.getByLabel("Upload portrait image",{exact:true}).setInputFiles({name:"Rose new upload.png",mimeType:"image/png",buffer:thirdBytes});await confirm(thirdId);
    assert.equal(library.list(f.id).length,count+1);
    assert.ok(library.list(f.id).some(i=>i.id===first.id));
    assert.equal((await player.request.patch(endpoint,{data:payload(first.id,thirdId)})).status(),403);
    assert.equal((await fetch(endpoint,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload(first.id,thirdId))})).status,401);
    const own=f.repo.get(f.id).session.characters.find(c=>c.id!==rose.id);
    const ownerToken=randomUUID()+randomUUID();grants.push({playerId:"portrait-owner",tokenHash:createHash("sha256").update(ownerToken).digest("hex"),grants:[{campaignId:f.id,characterIds:[own.id]}]});
    const nonOwnerGM=await browser.newContext({extraHTTPHeaders:{Authorization:"Bearer "+gmNonOwnerToken}});
    assert.equal((await nonOwnerGM.request.patch(endpoint,{data:payload(first.id,thirdId)})).status(),200);
    assert.equal((await nonOwnerGM.request.patch(endpoint,{data:payload(thirdId,first.id)})).status(),200);
    const invalid=await gm.request.patch(endpoint,{data:payload("a".repeat(64),thirdId)});assert.equal(invalid.status(),409);assert.match((await invalid.json()).error,/campaign library/);
    const malformed=await gm.request.patch(endpoint,{data:{...payload(first.id,thirdId),sheet:{}}});assert.equal(malformed.status(),400);
    const legacy=await gm.request.post(url+"/api/journey",{data:{campaignId:f.id,type:"advance"}});assert.equal(legacy.status(),409);assert.equal((await legacy.json()).code,"phase7_boundary");
    await sheetPage.close();await stop();await start();
    page=await gm.newPage();await page.goto(url+"/campaigns/"+f.id+"/characters/"+rose.id);
    await until(async()=> (await page.frameLocator("iframe.sheet-frame").locator(".portrait-frame img").getAttribute("src"))?.includes(thirdId));
    const owner=await browser.newContext({extraHTTPHeaders:{Authorization:"Bearer "+ownerToken}});
    assert.equal((await owner.request.patch(endpoint,{data:{campaignId:f.id,characterId:own.id,imageId:first.id,expectedImageId:null}})).status(),200);
    assert.equal((await owner.request.patch(endpoint,{data:payload(first.id,thirdId)})).status(),403);
    await page.goto(url+"/campaigns/"+f.id+"/play");
    await page.getByRole("button",{name:"Rules Library",exact:true}).click();
    await page.locator('[data-document-id="'+f.rule.id+'"] .rule-result-title').click();
    await page.locator(".rules-reader").getByText(/coppermoon players announce/).waitFor();
    // Remove only the intentional portrait changes when comparing every saved field.
    const after=structuredClone(f.repo.get(f.id).session);for(const ch of after.characters){const old=before.characters.find(c=>c.id===ch.id);if(old.portraitId===undefined)delete ch.portraitId;else ch.portraitId=old.portraitId;}
    assert.deepEqual(after,before);assert.deepEqual(protectedRows(),protectedBefore);
    assert.equal(f.repo.get(f.id).session.characters.length,before.characters.length);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({roseExistingImage:true,replacement:true,immediateSheet:true,refresh:true,restart:true,upload:true,canonicalReuse:true,ownerAuthorization:true,unauthorizedDenied:true,staleErrorVisible:true,legacyBlocked:true,libraryAndCampaignUnchanged:true,liveProvider:false}));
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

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
        pathToFileURL(path.join(root, "tests/fixtures/chat-attachment-runtime.mjs"))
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
    const rose=f.repo.get(f.id).session.characters.find(c=>c.name.includes("Rose"));assert.ok(rose);
    await page.goto(url+"/campaigns/"+f.id+"/play");
    const composer=page.getByLabel("Party declaration",{exact:true});await composer.fill("I keep low behind the cart.");
    const sheet=await gm.newPage();await sheet.goto(url+"/campaigns/"+f.id+"/characters/"+rose.id);
    const frame=sheet.frameLocator("iframe.sheet-frame");
    await frame.getByRole("button",{name:"Stage Sneak dice",exact:true}).click();
    await frame.getByText("Fine adjustments / bonus or penalty",{exact:true}).click();
    await frame.locator("#pool-base").fill("3");await frame.locator("#pool-skill").fill("1");await frame.locator("#pool-gear").fill("2");
    await frame.locator("#btn-roll-pool").click();await until(()=>f.repo.get(f.id).session.dice.length===1);
    await frame.getByRole("button",{name:"Attach roll to chat",exact:true}).click();
    await until(async()=> (await composer.inputValue()).includes("Sneak: 0 successes; Not pushed"));
    assert.ok((await composer.inputValue()).startsWith("I keep low behind the cart."));assert.equal(existsSync(log),false);
    await frame.locator("#btn-push").click();await until(()=>f.repo.get(f.id).session.dice[0].result.pushed);
    await frame.getByRole("button",{name:"Attach roll to chat",exact:true}).click();
    await until(async()=> (await composer.inputValue()).includes("Sneak: 1 successes; Pushed"));
    const text=await composer.inputValue();assert.match(text,/Rose Underbough/);assert.match(text,/Attribute banes: 2; gear banes: 2/);assert.match(text,/Willpower gained: 2/);assert.equal((text.match(/\[Saved roll:/g)||[]).length,1);assert.equal(existsSync(log),false);
    const before=structuredClone(f.repo.get(f.id).session), roll=before.dice[0];
    await composer.fill(text+"\nI continue quietly.");
    let sent;page.on("request",r=>{if(r.url().endsWith("/api/gameplay/conversation")&&r.method()==="POST")sent=r.postDataJSON();});
    const reply=page.waitForResponse(r=>r.url().endsWith("/api/gameplay/conversation")&&r.request().method()==="POST");
    await page.getByRole("button",{name:"Tell the GM",exact:true}).click();assert.equal((await reply).status(),200);
    await page.locator(".phase7-conversation").getByText(/Rose Underbough slips past the sentry with 1 success/).waitFor();
    const model=JSON.parse(readFileSync(log,"utf8").trim());assert.equal(model.successes,1);assert.equal(model.attributeDamage,2);assert.equal(model.canonicalPolicy,true);
    const retry=await gm.request.post(url+"/api/gameplay/conversation",{data:sent});assert.equal(retry.status(),200);assert.equal(readFileSync(log,"utf8").trim().split("\n").length,1);
    const forbidden=await player.request.get(url+"/api/gameplay/roll-attachment?"+new URLSearchParams({campaignId:f.id,characterId:rose.id,rollId:roll.id}));assert.equal(forbidden.status(),403);
    const after=f.repo.get(f.id).session;assert.deepEqual(after.characters,before.characters);assert.deepEqual(after.dice,before.dice);assert.deepEqual(after.campaign,before.campaign);assert.deepEqual(after.journal,before.journal);assert.deepEqual(after.locations,before.locations);
    await page.getByText("Shared dice history (1)",{exact:true}).click();await page.getByText(/Sneak.*1 successes.*pushed/i).last().waitFor();
    await page.getByRole("button",{name:"Rules Library",exact:true}).click();await page.getByLabel("Search Rules Library",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);console.log(JSON.stringify({normalAttach:true,pushedAttach:true,successAndBanes:true,appendPreservesText:true,noAutoSend:true,oneProviderCall:true,sharedHistory:true,permissions:true,retryNoMechanics:true,legacyLibraryPreserved:true,liveProvider:false}));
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

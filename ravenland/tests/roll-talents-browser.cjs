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
  const f = await setup('Plains');
  const {writeStationarySession}=require('../src/server/gameplay/completion.ts');
  const session=f.repo.get(f.id).session,ch=session.characters.find(c=>c.id===f.leader.id);ch.profession='Hunter';ch.sheet={...ch.sheet,profession:'Hunter',willpower:'4',talents:[{name:'Path of the Forest',rank:'1',type:'P'}]};f.repo.db.exec('BEGIN');writeStationarySession(f.repo,f.id,session);f.repo.db.exec('COMMIT');
  await f.declare();const first=f.roll();await f.say('[Saved roll: '+first+']');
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
        pathToFileURL(path.join(root, "tests/fixtures/roll-talents-runtime.mjs"))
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
    const models=()=>existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
    await page.goto(url+'/campaigns/'+f.id+'/play');const composer=page.getByLabel('Party declaration',{exact:true});await composer.fill('We continue north when navigation is resolved.');
    const sheet=await gm.newPage();sheet.on('pageerror',e=>errors.push(e.message));await sheet.goto(url+'/campaigns/'+f.id+'/characters/'+f.leader.id);
    const frame=sheet.frameLocator('iframe.sheet-frame');
    await frame.getByRole('button',{name:'Stage Survival dice',exact:true}).click();
    await frame.getByText('Fine adjustments / bonus or penalty',{exact:true}).click();await frame.locator('#pool-base').fill('3');await frame.locator('#pool-skill').fill('1');await frame.locator('#pool-gear').fill('0');
    await frame.locator('#btn-roll-pool').click();await until(()=>f.repo.get(f.id).session.dice.length===2);
    await frame.locator('#btn-push').click();await until(()=>f.repo.get(f.id).session.dice.at(-1).result.pushed);
    const raw=structuredClone(f.repo.get(f.id).session.dice.at(-1));assert.equal(raw.result.successes,0);const wpBefore=f.repo.get(f.id).session.characters.find(c=>c.id===f.leader.id).sheet.willpower;
    await frame.getByRole('button',{name:'Attach roll to chat',exact:true}).click();await until(async()=>(await composer.inputValue()).includes('[Saved roll: '+raw.id+']'));
    assert.equal(models().length,0);assert.equal(f.repo.get(f.id).session.campaign.hex,'V07');
    const select=frame.getByLabel(/^apply talent$/i);await select.waitFor();await select.selectOption('forest-navigation:1');
    await until(()=>f.repo.get(f.id).session.dice.at(-1).talentEffects?.length===1);
    await until(async()=>(await composer.inputValue()).includes('1 WP already spent'));
    assert.ok((await composer.inputValue()).startsWith('We continue north'));assert.equal(((await composer.inputValue()).match(/\[Saved roll:/g)||[]).length,1);assert.equal(models().length,0);
    let saved=f.repo.get(f.id).session;assert.equal(saved.characters.find(c=>c.id===f.leader.id).sheet.willpower,String(Number(wpBefore)-1));assert.deepEqual(saved.dice.at(-1).result,raw.result);
    await frame.locator('#willpower').waitFor({state:'attached'});assert.equal(await frame.locator('#willpower').inputValue(),String(Number(wpBefore)-1));
    const response=page.waitForResponse(r=>r.url().endsWith('/api/gameplay/conversation')&&r.request().method()==='POST');await page.getByRole('button',{name:'Tell the GM',exact:true}).click();assert.equal((await response).status(),200);
    await until(()=>f.repo.get(f.id).session.campaign.hex==='V05');assert.equal(f.repo.get(f.id).session.campaign.quarter,'Day');assert.equal(models().length,1);assert.equal(models()[0].rawSuccesses,0);assert.equal(models()[0].effective,true);assert.equal(models()[0].hex,'V05');
    await sheet.close();await page.close();await stop();await start();const reopened=await gm.newPage();await reopened.goto(url+'/campaigns/'+f.id+'/characters/'+f.leader.id);await reopened.frameLocator('iframe.sheet-frame').getByRole('button',{name:'Attach roll to chat',exact:true}).waitFor();assert.equal(f.repo.get(f.id).session.characters.find(c=>c.id===f.leader.id).sheet.willpower,String(Number(wpBefore)-1));
    await reader.goto(url+'/campaigns/'+f.id+'/play');await reader.getByRole('button',{name:'Tell the GM',exact:true}).waitFor();
    assert.deepEqual(errors,[]);console.log(JSON.stringify({controlledProvider:true,liveProvider:false,nativeWindows:false,inlineApply:true,pushedFailure:true,rawDiceUnchanged:true,wpOnce:true,draftRefresh:true,noAutoSend:true,partialQuarter:true,effectiveNarration:true,restart:true,desktopMobile:true,modelCalls:models().length}));
  } catch (e) {
    console.error(logs.split('\n').filter(l=>l.includes('talents')||l.includes('Error')).join('\n'));console.error(logs.slice(-1800));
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

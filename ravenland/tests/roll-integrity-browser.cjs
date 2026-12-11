const { encounterFixture: setup } = require("./fixtures/encounter-director.ts"),
  { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn,execFileSync } = require("node:child_process"),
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
    const current=()=>f.repo.get(f.id).session;
    await page.goto(url+'/campaigns/'+f.id+'/play');
    const composer=page.getByLabel('Party declaration',{exact:true});await composer.waitFor();
    if(process.argv.includes('--audit-before')){
      const legacyBridge=execFileSync('git',['show','0e25eae:ravenland/scripts/sheet-bridge.js'],{cwd:root,encoding:'utf8'}),generated=readFileSync(path.join(root,'public/character-sheet.html'),'utf8'),prior=generated.replace(readFileSync(path.join(root,'scripts/sheet-bridge.js'),'utf8'),legacyBridge);assert.notEqual(prior,generated);
      const legacy=await gm.newPage();await legacy.route('**/character-sheet-*.html*',r=>r.fulfill({status:200,contentType:'text/html',body:prior}));await legacy.goto(url+'/campaigns/'+f.id+'/characters/'+f.leader.id);const old=legacy.frameLocator('iframe.sheet-frame');await old.getByRole('button',{name:'Stage Lore dice',exact:true}).click();const n=current().dice.length;await old.locator('#btn-roll-pool').click();await until(()=>current().dice.length===n+1);const lore=current().dice.at(-1);await old.getByRole('button',{name:'Attach roll to chat',exact:true}).waitFor();await old.getByRole('button',{name:'Stage Survival dice',exact:true}).click();assert.equal(await old.getByRole('button',{name:'Attach roll to chat',exact:true}).isVisible(),true);await old.getByRole('button',{name:'Attach roll to chat',exact:true}).click();await until(async()=>(await composer.inputValue()).includes('[Saved roll: '+lore.id+']'));assert.equal(lore.original.skill,'Lore');assert.equal(current().dice.length,n+1);assert.match(await composer.inputValue(),/— Lore:/);console.log(JSON.stringify({prepatchReproduced:true,staged:'Survival',attachedActualSavedPool:'Lore',survivalWasNotRolled:true}));await legacy.close();
    }
    let sheet=await gm.newPage();await sheet.goto(url+'/campaigns/'+f.id+'/characters/'+f.leader.id);
    const frame=sheet.frameLocator('iframe.sheet-frame');
    const saved=[];for(const skill of ['Survival','Lore','Crafting','Scouting'])await frame.getByRole('button',{name:'Stage '+skill+' dice',exact:true}).click();assert.match(await frame.locator('#staged-label').textContent(),/Scouting/);
    for(const skill of ['Survival','Lore','Crafting','Scouting']){
      await frame.getByRole('button',{name:'Stage '+skill+' dice',exact:true}).click();
      assert.equal(await frame.getByRole('button',{name:'Attach roll to chat',exact:true}).isVisible(),false,'Staging must not attach a prior result');
      const expected=await Promise.all(['base','skill','gear'].map(k=>frame.locator('#pool-'+k).inputValue()));const n=current().dice.length;await frame.locator('#btn-roll-pool').click();await until(()=>current().dice.length===n+1);
      const card=structuredClone(current().dice.at(-1));saved.push(card);assert.deepEqual([card.original.attribute.length,card.original.skillDice.length,card.original.gear.length],expected.map(Number));assert.equal(card.original.skill,skill);assert.equal(card.result.skill,skill);assert.equal(card.phase7.identity.skillId,skill.toLowerCase());
      await frame.getByRole('button',{name:'Attach roll to chat',exact:true}).waitFor();
      if(!await frame.locator('#phase7-dice-history').evaluate(e=>e.open))await frame.locator('#phase7-dice-history summary').click();
      const row=frame.locator('#phase7-dice-history > div').filter({hasText:skill+':'}).first();await row.getByRole('button',{name:'Show result',exact:true}).click();
      await frame.getByRole('button',{name:'Attach roll to chat',exact:true}).click();await until(async()=>(await composer.inputValue()).includes('[Saved roll: '+card.id+']'));assert.match(await composer.inputValue(),new RegExp('— '+skill+':'));
    }
    // A staged Survival pool cannot attach the displayed older Crafting result.
    await frame.getByRole('button',{name:'Stage Survival dice',exact:true}).click();assert.equal(await frame.getByRole('button',{name:'Attach roll to chat',exact:true}).isVisible(),false);
    await frame.locator('#phase7-dice-history').evaluate(e=>e.open=true);const old=frame.locator('#phase7-dice-history > div').filter({hasText:'Survival:'}).first();await old.getByRole('button',{name:'Show result',exact:true}).click();await frame.getByRole('button',{name:'Attach roll to chat',exact:true}).click();await until(async()=>(await composer.inputValue()).includes('[Saved roll: '+saved[0].id+']'));assert.match(await composer.inputValue(),/— Survival:/);assert.match(await frame.locator('#staged-label').textContent(),/Saved result: Survival/);
    await sheet.close();sheet=await gm.newPage();await sheet.goto(url+'/campaigns/'+f.id+'/characters/'+f.watch.id);await sheet.frameLocator('iframe.sheet-frame').getByRole('button',{name:'Stage Survival dice',exact:true}).click();const n=current().dice.length;await sheet.frameLocator('iframe.sheet-frame').locator('#btn-roll-pool').click();await until(()=>current().dice.length===n+1);assert.equal(current().dice.at(-1).characterId,f.watch.id);await sheet.reload();await sheet.frameLocator('iframe.sheet-frame').getByRole('button',{name:'Attach roll to chat',exact:true}).waitFor();
    for(const card of saved){const stored=current().dice.find(c=>c.id===card.id);assert.deepEqual(stored.original,card.original);assert.deepEqual(stored.result,card.result);}
    await page.reload();await composer.waitFor();assert.equal(errors.length,0);console.log(JSON.stringify({controlledProvider:true,paidCalls:0,actualSkillButtons:true,staleAttachHidden:true,skills:['Survival','Lore','Crafting','Scouting'],olderHistory:true,characterSwitch:true,refresh:true,savedIdentityUnchanged:true}));
  }catch(e){console.error(logs.slice(-6500));throw e;}finally{await browser?.close();await stop();f.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

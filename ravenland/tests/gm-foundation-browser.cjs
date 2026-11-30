const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  {
    mkdtempSync,
    rmSync,
    writeFileSync,
    readFileSync,
    mkdirSync,
  } = require("node:fs"),
  { tmpdir } = require("node:os"),
  path = require("node:path"),
  net = require("node:net"),
  { randomUUID, createHash } = require("node:crypto"),
  { pathToFileURL } = require("node:url");
const { sharedFixture } = require("./shared-play-fixture.ts"),
  { backupCampaign } = require("../scripts/phase7-backup.ts"),
  { adoptGMFoundation } = require("../scripts/phase7-gm-foundation.ts");
(async () => {
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-71-browser-")),
    f = await sharedFixture(folder);
  let server,
    browser,
    logs = "";
  const errors = [];
  const control = path.join(folder, "dice.json"),
    models = path.join(folder, "models.log");
  writeFileSync(control, JSON.stringify({ value: 6 }));
  const record = f.repo.get(f.id);
  record.session.campaign.quarter = "Night";
  record.session.campaign.hex = "V09";
  record.session.campaign.location = "Dark Forest";
  record.session.campaign.terrain = "Dark Forest";
  f.repo.db.exec("BEGIN IMMEDIATE");
  require("../src/server/gameplay/completion.ts").writeStationarySession(
    f.repo,
    f.id,
    record.session,
  );
  f.repo.db.exec("COMMIT");
  f.plan("Elyanna keeps watch, Edrus sleeps, Grogahx sleeps, and Rose sleeps.");
  await backupCampaign({
    database: f.p.database,
    output: path.join(folder, "gm-backup"),
    assets: { profile: f.p.root },
    quiesced: true,
  });
  adoptGMFoundation(f.p.root, path.join(folder, "gm-backup"));
  const ids = ["brom", "ilva", "pip", "nerys"],
    tokens = ids.map(() => randomUUID() + randomUUID()),
    grants = ids.map((id, i) => ({
      playerId: "browser-player-" + i,
      tokenHash: createHash("sha256").update(tokens[i]).digest("hex"),
      grants: [{ campaignId: f.id, characterIds: [id] }],
    }));
  const port = await new Promise((r) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const n = s.address().port;
        s.close(() => r(n));
      });
    }),
    url = "http://127.0.0.1:" + port;
  async function until(fn) {
    for (let i = 0; i < 350; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 120));
    }
    console.log(
      "GM turn status",
      f.repo.db
        .prepare("SELECT kind,status,model_calls FROM phase7_gm_turns")
        .all(),
    );
    console.log(
      "saved message roles",
      f.repo.get(f.id).session.messages.map((m) => ({
        role: m.role,
        author: m.author,
        unavailable: m.text.includes("unavailable"),
      })),
    );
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
      OPENAI_API_KEY: "controlled-transport-only",
      RAVENLAND_AI_MODE: "openai",
      RAVENLAND_TEST_DICE_FILE: control,
      RAVENLAND_TEST_MODEL_LOG: models,
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/phase71-runtime.mjs"))
          .href,
    };
    delete env.RAVENLAND_LOCAL_RUNTIME_KEY;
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
        server.once("exit", r);
        server.kill("SIGTERM");
      });
  }
  try {
    await start();
    browser = await chromium.launch({
      headless: true,
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const contexts = [],
      pages = [];
    for (let i = 0; i < 4; i++) {
      const context = await browser.newContext({
        extraHTTPHeaders: { Authorization: "Bearer " + tokens[i] },
      });
      contexts.push(context);
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", async (r) => {
        if (r.request().method() === "POST" && !r.ok())
          console.log("POST failed", r.status(), await r.text());
      });
      await page.goto(url + "/campaigns/" + f.id + "/play");
      await page.getByRole("button", { name: "Tell the GM" }).waitFor();
      pages.push(page);
    }
    const page = pages[3];
    await page
      .getByLabel("Party declaration", { exact: true })
      .fill(
        "Describe the forest around our camp. Elyanna listens carefully for movement in the darkness.",
      );
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await until(() =>
      f.repo
        .get(f.id)
        .session.messages.some((m) =>
          m.text.includes("Elyanna, roll Scouting"),
        ),
    );
    const sheet = await contexts[3].newPage();
    await sheet.goto(url + "/campaigns/" + f.id + "/characters/nerys");
    const frame = sheet.frameLocator("iframe");
    await frame
      .getByRole("button", { name: "Stage Scouting dice", exact: true })
      .click();
    await frame.locator("#btn-roll-pool").click();
    await until(() =>
      f.repo
        .get(f.id)
        .session.dice?.some(
          (d) => d.characterId === "nerys" && d.result.skill === "Scouting",
        ),
    );
    await until(() =>
      f.repo
        .get(f.id)
        .session.messages.some((m) => m.text.includes("saved successes")),
    );
    const dice = f.repo
      .get(f.id)
      .session.dice.find(
        (d) => d.characterId === "nerys" && d.result.skill === "Scouting",
      );
    const outcome = `using ${dice.result.successes} saved successes`;
    for (const p of pages)
      await p.getByText(new RegExp(outcome)).first().waitFor();
    const denied = await pages[0].evaluate(async (id) => {
      const r = await fetch(
        "/api/gameplay?" +
          new URLSearchParams({ campaignId: id, actorId: "nerys" }),
      );
      return r.status;
    }, f.id);
    assert.notEqual(denied, 200);
    const history = await page.evaluate(
      async ({ id }) => {
        const r = await fetch(
          "/api/gameplay/shared?" +
            new URLSearchParams({ campaignId: id, actorId: "nerys" }),
        );
        return (await r.json()).history;
      },
      { id: f.id },
    );
    assert.equal(
      history.find((r) => r.id === dice.id).playerId,
      "browser-player-3",
    );
    const before = f.repo.get(f.id).session,
      turns = f.repo.db
        .prepare("SELECT * FROM phase7_gm_turns ORDER BY sequence")
        .all();
    assert.equal(turns.length, 2);
    assert.ok(turns.every((t) => t.status === "complete"));
    assert.equal(
      turns.reduce((n, t) => n + t.model_calls, 0),
      2,
    );
    assert.equal(before.campaign.quarter, "Night");
    assert.equal(
      before.messages.filter((m) => m.role === "player").at(-1).playerId,
      "browser-player-3",
    );
    const requests = readFileSync(models, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].hasScene, true);
    assert.equal(requests[0].hasSheet, true);
    assert.equal(requests[1].hasSavedRoll, true);
    await sheet.close();
    for (const p of pages) await p.goto("about:blank");
    await stop();
    await start();
    for (const p of pages) {
      await p.goto(url + "/campaigns/" + f.id + "/play");
      await p.getByText(new RegExp(outcome)).first().waitFor();
    }
    assert.deepEqual(f.repo.get(f.id).session, before);
    assert.equal(readFileSync(models, "utf8").trim().split("\n").length, 2);
    assert.deepEqual(errors, []);
    const output = process.env.RAVENLAND_BROWSER_ARTIFACT_DIR;
    if (output) {
      mkdirSync(output, { recursive: true });
      await pages[3]
        .getByText(new RegExp(outcome))
        .first()
        .scrollIntoViewIfNeeded();
      await pages[3].screenshot({
        path: path.join(output, "phase71a-shared-scene-desktop.png"),
        fullPage: false,
      });
      await pages[3].setViewportSize({ width: 390, height: 844 });
      await pages[3]
        .getByText(new RegExp(outcome))
        .first()
        .scrollIntoViewIfNeeded();
      await pages[3].screenshot({
        path: path.join(output, "phase71a-shared-scene-mobile.png"),
        fullPage: false,
      });
    }
    console.log(
      JSON.stringify({
        players: 4,
        scene: "Night V09 Dark Forest",
        savedScouting: !!dice,
        modelCalls: 2,
        contextBytes: requests.map((r) => r.bytes),
        restart: true,
        ownershipDenied: true,
        controlledProvider: true,
      }),
    );
  } finally {
    await browser?.close();
    await stop();
    f.close();
    rmSync(folder, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

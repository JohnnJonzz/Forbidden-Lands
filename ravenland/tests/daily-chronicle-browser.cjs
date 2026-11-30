const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  {
    mkdtempSync,
    rmSync,
    mkdirSync,
    readFileSync,
    writeFileSync,
  } = require("node:fs"),
  path = require("node:path"),
  { tmpdir } = require("node:os"),
  net = require("node:net"),
  { randomUUID, createHash } = require("node:crypto"),
  { pathToFileURL } = require("node:url");
const {
    chronicleFixture,
    readyNight,
  } = require("./daily-chronicle-fixture.ts"),
  { writeStationarySession } = require("../src/server/gameplay/completion.ts");
(async () => {
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-71b1-browser-")),
    f = await chronicleFixture(folder),
    models = path.join(folder, "models.jsonl"),
    output =
      process.env.RAVENLAND_BROWSER_ARTIFACT_DIR ||
      path.join(folder, "screens");
  mkdirSync(output, { recursive: true });
  let server,
    browser,
    logs = "";
  const errors = [];
  function seed() {
    const s = f.repo.get(f.id).session;
    for (let i = 0; i < 32; i++) {
      s.messages.push({
        id: randomUUID(),
        role: "player",
        author: "Earlier player",
        text:
          "We consider the ordinary stones and branches beside the camp. " + i,
      });
      s.messages.push({
        id: randomUUID(),
        role: "gm",
        author: "Earlier Game Master",
        text:
          "The ordinary stones and branches remain as they were. ".repeat(5) +
          i,
      });
    }
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
  }
  {
    const s = f.repo.get(f.id).session;
    s.campaign.location = "Dunscar outskirts";
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
  }
  seed();
  await readyNight(f);
  const ids = ["brom", "pip", "nerys"],
    tokens = ids.map(() => randomUUID() + randomUUID()),
    grants = ids.map((id, i) => ({
      playerId: "knowledge-player-" + i,
      tokenHash: createHash("sha256").update(tokens[i]).digest("hex"),
      grants: [{ campaignId: f.id, characterIds: [id] }],
    }));
  f.repo.db
    .prepare("INSERT INTO table_gm_settings VALUES (?,?,?,?,?)")
    .run(
      f.id,
      "knowledge-player-2",
      1,
      "test-controller",
      new Date().toISOString(),
    );
  const port = await new Promise((r) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const n = s.address().port;
        s.close(() => r(n));
      });
    }),
    url = "http://127.0.0.1:" + port;
  async function until(fn) {
    for (let i = 0; i < 400; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw Error("Timed out " + logs.slice(-1800));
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
      OPENAI_BASE_URL: "https://api.openai.com/v1",
      RAVENLAND_AI_MODE: "openai",
      RAVENLAND_CHRONICLE_MODEL_LOG: models,
      RAVENLAND_CHRONICLE_CONTROL: path.join(folder, "control.txt"),
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/phase71b1-runtime.mjs"))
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
  async function open(context) {
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    return page;
  }
  async function tell(page, text, expected) {
    await page.getByLabel("Party declaration", { exact: true }).fill(text);
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await until(() =>
      f.repo.get(f.id).session.messages.some((m) => m.text.includes(expected)),
    );
    await until(
      async () =>
        (await page
          .getByLabel("Party declaration", { exact: true })
          .inputValue()) === "",
    );
  }
  try {
    await start();
    browser = await chromium.launch({
      headless: true,
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const gmContext = await browser.newContext({
      extraHTTPHeaders: { Authorization: "Bearer " + tokens[2] },
      viewport: { width: 1440, height: 900 },
    });
    let gm = await open(gmContext);
    const mechanics = () => {
        const { messages, journal, ...s } = f.repo.get(f.id).session;
        return s;
      },
      before = mechanics();
    await gm
      .getByLabel("Party declaration", { exact: true })
      .fill("Complete Night.");
    await gm.getByRole("button", { name: "Tell the GM", exact: true }).click();
    await gm
      .getByRole("button", { name: "Generate Chronicle", exact: true })
      .waitFor();
    assert.equal(f.repo.get(f.id).session.campaign.quarter, "Night");
    const dates = await gm.getByLabel("Chronicle date").inputValue();
    assert.ok(dates.includes("13th Springrise"));
    await gm
      .getByRole("button", { name: "Generate Chronicle", exact: true })
      .click();
    await until(async () =>
      (await gm.getByLabel("Chronicle draft").inputValue()).includes(
        "leaf motifs",
      ),
    );
    assert.deepEqual(mechanics(), before);
    await gm
      .getByLabel("Chronicle draft")
      .fill(
        "Elyanna met a fox in the Dark Forest and carved a walking stick with leaf motifs. Rose remained suspicious. No magical ability or inventory change was recorded.",
      );
    await gm
      .getByRole("button", { name: "Keep Edited Draft", exact: true })
      .click();
    await gm
      .getByRole("button", { name: "Save to Journal", exact: true })
      .click();
    await until(
      () =>
        f.repo
          .get(f.id)
          .session.journal.filter((j) => j.knowledge?.chronicle === "daily")
          .length === 1,
    );
    await gm.screenshot({ path: path.join(output, "desktop-chronicle.png") });
    await gm
      .getByRole("button", { name: "Regenerate Draft", exact: true })
      .click();
    await until(
      () => readFileSync(models, "utf8").trim().split("\n").length === 2,
    );
    await gm.goto("about:blank"); // disconnect the generation UI; server persists the optional draft.
    gm = await open(gmContext);
    await gm
      .getByRole("button", { name: "Review Today's Chronicle", exact: true })
      .click();
    await gm
      .getByText("Replacement draft — existing draft preserved", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      f.repo.get(f.id).session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      1,
    );
    await gm.setViewportSize({ width: 390, height: 844 });
    await gm
      .getByLabel("Scrollable adventure", { exact: true })
      .evaluate((el) => (el.scrollTop = 0));
    await gm.screenshot({ path: path.join(output, "mobile-chronicle.png") });
    writeFileSync(path.join(folder, "control.txt"), "reject");
    await gm
      .getByRole("button", { name: "Regenerate Draft", exact: true })
      .click();
    await gm
      .getByRole("alert")
      .filter({ hasText: /provider|rate|request/i })
      .waitFor();
    assert.equal(f.repo.get(f.id).session.campaign.quarter, "Night");
    await gm.setViewportSize({ width: 390, height: 844 });
    await gm
      .getByLabel("Scrollable adventure", { exact: true })
      .evaluate((el) => (el.scrollTop = 0));
    await gm.screenshot({
      path: path.join(output, "mobile-provider-error.png"),
    });
    const scroll = gm.getByLabel("Scrollable adventure", { exact: true }),
      divider = await gm.locator(".session-divider").boundingBox();
    await scroll.hover();
    await gm.mouse.wheel(0, 600);
    await until(() => scroll.evaluate((el) => el.scrollTop > 0));
    assert.ok(
      Math.abs(
        (await gm.locator(".session-divider").boundingBox()).y - divider.y,
      ) < 1.1,
    );
    const playerContext = await browser.newContext({
        extraHTTPHeaders: { Authorization: "Bearer " + tokens[1] },
        viewport: { width: 900, height: 900 },
      }),
      player = await open(playerContext);
    await player.getByRole("button", { name: "Journal", exact: true }).click();
    await player
      .getByText("A Day in the Ravenlands", { exact: true })
      .waitFor();
    assert.equal(
      await player
        .getByRole("button", { name: "Generate Chronicle", exact: true })
        .count(),
      0,
    );
    assert.equal(
      (
        await playerContext.request.get(
          url + "/api/gameplay/chronicle?campaignId=" + f.id + "&actorId=pip",
        )
      ).status(),
      403,
    );
    await gm.goto("about:blank");
    await player.goto("about:blank");
    await stop();
    await start();
    gm = await open(gmContext);
    await tell(
      gm,
      "What do you remember about our night in the Dark Forest?",
      "During that night in the Dark Forest",
    );
    assert.deepEqual(mechanics(), before);
    await gm
      .getByLabel("Party declaration", { exact: true })
      .fill("Complete Night.");
    await gm.getByRole("button", { name: "Tell the GM", exact: true }).click();
    await gm
      .getByRole("button", { name: "Continue Without Chronicle", exact: true })
      .click();
    await until(() => f.repo.get(f.id).session.campaign.quarter === "Morning");
    const completionCount = f.repo.db
      .prepare("SELECT count(*) n FROM phase7_completions")
      .get().n;
    await gm.reload();
    assert.equal(
      f.repo.db.prepare("SELECT count(*) n FROM phase7_completions").get().n,
      completionCount,
    );
    assert.equal(
      f.repo.get(f.id).session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      1,
    );
    const calls = readFileSync(models, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(calls.filter((c) => c.chronicle).length, 3);
    assert.equal(calls.filter((c) => c.recall).length, 1);
    assert.equal(
      calls.some((c) => c.secretLeak),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        controlledProvider: true,
        liveProvider: false,
        modelCalls: calls.length,
        chronicleCalls: 3,
        dayFilter: true,
        partialDay: true,
        editedSave: true,
        disconnect: true,
        restart: true,
        recall: true,
        playerAccess: true,
        advanceOnce: true,
        mobileFixedHeader: true,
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

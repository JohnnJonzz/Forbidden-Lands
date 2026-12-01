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
const { integrityFixture } = require("./gameplay-integrity-fixture.ts");
const {
  writeStationarySession,
} = require("../src/server/gameplay/completion.ts");
(async () => {
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-71b2-browser-")),
    f = await integrityFixture(folder),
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
    s.campaign.location = "Dark Forest";
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
  }
  seed();
  const ids = ["brom", "pip", "nerys"],
    tokens = ids.map(() => randomUUID() + randomUUID()),
    grants = ids.map((id, i) => ({
      playerId: "knowledge-player-" + i,
      tokenHash: createHash("sha256").update(tokens[i]).digest("hex"),
      grants: [
        {
          campaignId: f.id,
          characterIds: i === 2 ? ["brom", "ilva", "pip", "nerys"] : [id],
        },
      ],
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
      RAVENLAND_INTEGRITY_MODEL_LOG: models,
      RAVENLAND_INTEGRITY_DICE: path.join(folder, "dice.json"),
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/phase71b2-runtime.mjs"))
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
  writeFileSync(path.join(folder, "dice.json"), JSON.stringify({ value: 2 }));
  try {
    await start();
    browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.RAVENLAND_BROWSER_BINARY ||
        (process.platform === "linux" &&
        require("node:fs").existsSync("/usr/bin/chromium")
          ? "/usr/bin/chromium"
          : undefined),
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const context = await browser.newContext({
        extraHTTPHeaders: { Authorization: "Bearer " + tokens[2] },
        viewport: { width: 1440, height: 900 },
      }),
      page = await open(context);
    const sheets = [];
    for (const id of ["brom", "ilva", "pip", "nerys"]) {
      const sheet = await context.newPage();
      await sheet.goto(url + "/campaigns/" + f.id + "/characters/" + id);
      const frame = sheet.frameLocator("iframe");
      await frame.getByLabel("Roll type", { exact: true }).waitFor();
      for (const resource of ["food", "water"]) {
        await frame
          .getByRole("button", { name: "Roll " + resource, exact: true })
          .click();
        await until(() =>
          f.repo.db
            .prepare(
              "SELECT 1 FROM phase7_shared_consumption WHERE character_id=? AND resource=?",
            )
            .get(id, resource),
        );
        assert.equal(
          f.repo.get(f.id).session.characters.find((ch) => ch.id === id).sheet[
            "res-" + resource
          ],
          "D6",
        );
        await frame.getByText(/Saved resource result/).waitFor();
        assert.equal(await frame.locator("#btn-push").isEnabled(), false);
      }
      sheets.push(sheet);
    }
    await page
      .getByLabel("Daily Food and Water status")
      .getByText(/8 of 8 satisfied/)
      .waitFor();
    assert.equal(
      f
        .all()
        .filter(
          (q) => q.procedure.startsWith("daily-") && q.status !== "superseded",
        ).length,
      0,
    );
    async function complete() {
      await page
        .getByLabel("Party declaration", { exact: true })
        .fill(
          "Food rolls have been made, please complete the Night Quarter Day.",
        );
      await page
        .getByRole("button", { name: "Tell the GM", exact: true })
        .click();
      await page
        .getByRole("button", {
          name: "Continue Without Chronicle",
          exact: true,
        })
        .waitFor();
      const response = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/gameplay/conversation") &&
          r.request().method() === "POST",
      );
      await page
        .getByRole("button", {
          name: "Continue Without Chronicle",
          exact: true,
        })
        .click();
      return response;
    }
    const blocked = await complete(),
      payload = await blocked.json();
    assert.equal(payload.operationResult.status, "blocked");
    assert.equal(f.repo.get(f.id).session.campaign.quarter, "Night");
    assert.match(payload.text, /Rose.*Cold|warmth/);
    assert.doesNotMatch(payload.text, /Night is complete|replenished/);
    await page.getByText(/Night remains open/).waitFor();
    await page.screenshot({
      path: path.join(output, "night-blocked-desktop.png"),
    });
    await page
      .getByLabel("Actual warmth reason")
      .fill(
        "The Table GM establishes that Rose warms beside the actual camp fire before recovery.",
      );
    const warmthResponse = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/gameplay/quarter") &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("button", { name: /Record actual warmth: Rose/ })
      .click();
    const warmth = await warmthResponse;
    assert.equal(warmth.ok(), true, JSON.stringify(await warmth.json()));
    await until(
      async () =>
        !(await page
          .getByRole("button", { name: /Record actual warmth: Rose/ })
          .count()),
    );
    const done = await complete(),
      result = await done.json();
    assert.equal(result.operationResult.status, "completed");
    assert.match(result.text, /Morning/);
    assert.ok(result.text.includes(f.repo.get(f.id).session.campaign.date));
    assert.equal(f.repo.get(f.id).session.campaign.quarter, "Morning");
    const count = f.repo.db
      .prepare("SELECT count(*) n FROM phase7_completions")
      .get().n;
    const retry = await context.request.post(
      url + "/api/gameplay/conversation",
      { data: done.request().postDataJSON() },
    );
    assert.ok([200, 409].includes(retry.status()));
    assert.equal(
      f.repo.db.prepare("SELECT count(*) n FROM phase7_completions").get().n,
      count,
    );
    for (const ch of f.repo.get(f.id).session.characters)
      for (const res of ["food", "water"])
        assert.equal(ch.sheet["res-" + res], "D6");
    for (const sh of sheets) await sh.close();
    await page.goto("about:blank");
    await stop();
    await start();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    assert.equal(f.repo.get(f.id).session.campaign.quarter, "Morning");
    assert.equal(
      f.repo.db.prepare("SELECT count(*) n FROM phase7_completions").get().n,
      count,
    );
    await page.screenshot({ path: path.join(output, "morning-mobile.png") });
    const calls = readFileSync(models, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(
      calls.some((c) => c.input?.includes("Food rolls have been made")),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        liveProvider: false,
        controlledProvider: true,
        modelCalls: calls.length,
        eightSheetRolls: true,
        noSecondSubmission: true,
        stepDownOnce: true,
        staleDailyChecks: 0,
        blockedNarrationGrounded: true,
        actualWarmth: true,
        committedMorningOnce: true,
        restart: true,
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

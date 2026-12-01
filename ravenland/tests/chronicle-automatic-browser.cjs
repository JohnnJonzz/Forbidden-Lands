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
  const live = process.argv.includes("--live");
  if (live) {
    if (
      process.env.RAVENLAND_LIVE_CHRONICLE_AUTHORIZED !== "one-development-call"
    )
      throw Error(
        "Live Chronicle acceptance BLOCKED: authorize exactly one paid development request with RAVENLAND_LIVE_CHRONICLE_AUTHORIZED=one-development-call.",
      );
    require("@next/env").loadEnvConfig(process.cwd(), true);
    if (!process.env.OPENAI_API_KEY?.trim())
      throw Error(
        "Live Chronicle acceptance BLOCKED: no development OPENAI_API_KEY is configured.",
      );
    if (
      process.env.RAVENLAND_CONTROLLED_PROVIDER === "1" ||
      /--(?:import|require)|(?:^|\s)-r\s/.test(process.env.NODE_OPTIONS ?? "")
    )
      throw Error(
        "Remove controlled providers and preload overrides for live acceptance.",
      );
    if (
      process.env.OPENAI_BASE_URL &&
      process.env.OPENAI_BASE_URL !== "https://api.openai.com/v1"
    )
      throw Error("Live acceptance requires the real OpenAI API endpoint.");
  }
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-chronicle-auto-")),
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
      OPENAI_API_KEY: live
        ? process.env.OPENAI_API_KEY
        : "controlled-no-network",
      OPENAI_BASE_URL: "https://api.openai.com/v1",
      RAVENLAND_AI_MODE: "openai",
      RAVENLAND_CHRONICLE_AUDIT_LOG: models,
      RAVENLAND_INTEGRITY_MODEL_LOG: path.join(
        folder,
        "controlled-calls.jsonl",
      ),
      RAVENLAND_INTEGRITY_DICE: path.join(folder, "dice.json"),
      NODE_OPTIONS:
        (live
          ? ""
          : " --import=" +
            pathToFileURL(
              path.join(root, "tests/fixtures/phase71b2-runtime.mjs"),
            ).href) +
        " --import=" +
        pathToFileURL(
          path.join(root, "tests/fixtures/chronicle-provider-audit.mjs"),
        ).href,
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
    const before = f.repo.get(f.id).session,
      mechanics = ({ messages, journal, ...rest }) => rest;
    assert.equal(
      before.journal.filter((j) => j.knowledge?.chronicle).length,
      0,
    );
    await page
      .getByRole("button", { name: "Review Today's Chronicle", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Generate Chronicle", exact: true })
      .waitFor();
    const generatedResponse = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/gameplay/chronicle") &&
        r.request().method() === "POST" &&
        r.request().postDataJSON().operation === "generate",
    );
    await page
      .getByRole("button", { name: "Generate Chronicle", exact: true })
      .click();
    const response = await generatedResponse,
      result = await response.json();
    assert.equal("text" in response.request().postDataJSON(), false);
    assert.equal("title" in response.request().postDataJSON(), false);
    assert.ok(response.ok());
    if (result.status === "provider_error") {
      await page.getByRole("alert").waitFor();
      assert.equal(
        f.repo.get(f.id).session.journal.filter((j) => j.knowledge?.chronicle)
          .length,
        0,
      );
      throw Error("Automatic Chronicle generation FAILED: " + result.error);
    }
    assert.equal(result.status, "draft");
    await until(
      async () =>
        (await page.getByLabel("Chronicle draft").inputValue()).length > 120,
    );
    const text = await page.getByLabel("Chronicle draft").inputValue();
    assert.ok(text.length > 120);
    assert.equal(
      before.messages.some((m) => m.text === text),
      false,
    );
    for (const expected of [
      /camp|shelter/i,
      /forag|gather|vegetab|food/i,
      /watch|vigil/i,
      /fox/i,
      /carv|walking stick/i,
      /leaf|leaves/i,
    ])
      assert.match(text, expected);
    const audit = readFileSync(models, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(audit.length, 1);
    const call = audit[0];
    assert.equal(call.origin, "https://api.openai.com");
    assert.equal(call.status, 200);
    assert.equal(call.selectedDate, f.date);
    assert.ok(
      call.quarters.includes("Evening") && call.quarters.includes("Night"),
    );
    assert.ok(
      Object.values(call.coverage).every(Boolean),
      JSON.stringify(call.coverage),
    );
    const hash = (value) =>
      createHash("sha256").update(JSON.stringify(value)).digest("hex");
    assert.equal(hash(text), call.returnedTextHash);
    assert.equal(result.provenance.generatedTextHash, hash(text));
    assert.equal(result.provenance.contextHash, call.contextHash);
    assert.equal(
      result.provenance.origin,
      live ? "openai" : "controlled-provider",
    );
    if (live) {
      assert.ok(call.providerRequestId);
      assert.doesNotMatch(call.providerRequestId, /controlled|fixture|mock/);
    }
    // Deliberately never fill or edit the title/draft fields.
    await page
      .getByRole("button", { name: "Save to Journal", exact: true })
      .click();
    await until(() =>
      f.repo
        .get(f.id)
        .session.journal.some((j) => j.knowledge?.chronicle === "daily"),
    );
    const saved = f.repo
      .get(f.id)
      .session.journal.find((j) => j.knowledge?.chronicle === "daily");
    assert.equal(saved.text, text);
    assert.equal(saved.knowledge.chronicleSource.edited, false);
    assert.equal(
      saved.knowledge.chronicleSource.generatedTextHash,
      call.returnedTextHash,
    );
    assert.deepEqual(mechanics(f.repo.get(f.id).session), mechanics(before));
    await page.reload();
    assert.equal(readFileSync(models, "utf8").trim().split("\n").length, 1);
    assert.equal(
      f.repo.get(f.id).session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      1,
    );
    await page
      .getByRole("button", { name: "Review Today's Chronicle", exact: true })
      .click();
    await page.getByLabel("Chronicle draft").waitFor();
    assert.equal(await page.getByLabel("Chronicle draft").inputValue(), text);
    await page.screenshot({
      path: path.join(
        output,
        (live ? "live" : "controlled") + "-automatic-chronicle-desktop.png",
      ),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByLabel("Scrollable adventure", { exact: true })
      .evaluate((el) => (el.scrollTop = 0));
    await page.screenshot({
      path: path.join(
        output,
        (live ? "live" : "controlled") + "-automatic-chronicle-mobile.png",
      ),
    });
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        liveProvider: live,
        controlledProvider: !live,
        providerCalls: 1,
        manualTextInput: false,
        automaticDraft: true,
        uneditedSave: true,
        date: f.date,
        recordedQuarters: call.quarters,
        sourceCoverage: call.coverage,
        providerRequestId: call.providerRequestId,
        providerResponseHash: call.returnedTextHash,
        displayAndJournalMatch: true,
        mechanicsUnchanged: true,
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

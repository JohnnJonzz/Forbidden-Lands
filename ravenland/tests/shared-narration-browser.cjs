const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  {
    mkdtempSync,
    rmSync,
    readFileSync,
    existsSync,
    mkdirSync,
  } = require("node:fs"),
  path = require("node:path"),
  { tmpdir } = require("node:os"),
  net = require("node:net"),
  { randomUUID, createHash } = require("node:crypto"),
  { pathToFileURL } = require("node:url");
const { sharedFixture } = require("./shared-play-fixture.ts"),
  { backupCampaign } = require("../scripts/phase7-backup.ts"),
  { adoptGMFoundation } = require("../scripts/phase7-gm-foundation.ts"),
  { writeStationarySession } = require("../src/server/gameplay/completion.ts");
(async () => {
  const live = process.argv.includes("--live");
  if (live) {
    if (
      process.env.RAVENLAND_LIVE_NARRATION_AUTHORIZED !==
      "two-development-calls"
    )
      throw Error(
        "Live acceptance BLOCKED: authorize two development calls with RAVENLAND_LIVE_NARRATION_AUTHORIZED=two-development-calls.",
      );
    require("@next/env").loadEnvConfig(process.cwd(), true);
    if (!process.env.OPENAI_API_KEY?.trim())
      throw Error(
        "Live acceptance BLOCKED: no development OPENAI_API_KEY is configured.",
      );
    if (/phase7.*runtime|narration.*audit/.test(process.env.NODE_OPTIONS || ""))
      throw Error(
        "Remove controlled provider imports from NODE_OPTIONS for the live test.",
      );
  }
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-narration-browser-")),
    f = await sharedFixture(folder),
    callLog = path.join(folder, "calls.jsonl");
  let server,
    browser,
    logs = "";
  const errors = [];
  const record = f.repo.get(f.id);
  record.session.campaign.quarter = "Night";
  record.session.campaign.hex = "V09";
  record.session.campaign.location = "Dark Forest";
  record.session.campaign.terrain = "Dark Forest";
  f.repo.db.exec("BEGIN IMMEDIATE");
  writeStationarySession(f.repo, f.id, record.session);
  f.repo.db.exec("COMMIT");
  f.plan("Elyanna keeps watch, Edrus sleeps, Grogahx sleeps, and Rose sleeps.");
  await backupCampaign({
    database: f.p.database,
    output: path.join(folder, "gm-backup"),
    assets: { profile: f.p.root },
    quiesced: true,
  });
  adoptGMFoundation(f.p.root, path.join(folder, "gm-backup"));
  const token = randomUUID() + randomUUID(),
    playerId = "narration-player",
    grants = [
      {
        playerId,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        grants: [{ campaignId: f.id, characterIds: ["nerys"] }],
      },
    ];
  // A genuinely assigned Table GM can inspect approved private rule excerpts; no public PDF access is added.
  f.repo.db
    .prepare("INSERT INTO table_gm_settings VALUES (?,?,?,?,?)")
    .run(
      f.id,
      playerId,
      1,
      "disposable-test-controller",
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
    for (let i = 0; i < 650; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw Error("Acceptance timed out. " + logs.slice(-1500));
  }
  async function start(missingKey = false) {
    const env = {
      ...process.env,
      RAVENLAND_PHASE7_PROFILE: f.file,
      RAVENLAND_DB_PATH: f.p.database,
      RAVENLAND_IMAGE_DIR: f.p.images,
      RAVENLAND_SOURCEBOOK_DIR: f.p.sourcebooks,
      RAVENLAND_PLAYER_GRANTS: JSON.stringify(grants),
      OPENAI_API_KEY: missingKey
        ? ""
        : live
          ? process.env.OPENAI_API_KEY
          : "controlled-transport-not-real",
      OPENAI_BASE_URL: "https://api.openai.com/v1",
      RAVENLAND_AI_MODE: "openai",
      RAVENLAND_NARRATION_CONTROLLED: live ? "false" : "true",
      RAVENLAND_NARRATION_CALL_LOG: callLog,
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(
          path.join(root, "tests/fixtures/phase71-narration-audit.mjs"),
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
  function mechanics(s) {
    const { messages, ...rest } = s;
    return rest;
  }
  try {
    await start();
    browser = await chromium.launch({
      headless: true,
      executablePath:
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const context = await browser.newContext({
        extraHTTPHeaders: { Authorization: "Bearer " + token },
      }),
      page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    const before = mechanics(f.repo.get(f.id).session);
    const inputs = [
      "Describe the Dark Forest around our camp. Elyanna stands watch while the others sleep. Continue the scene naturally.",
      "Elyanna studies the shapes within the firelight. Describe what she can see without leaving her post.",
    ];
    const replies = [];
    for (let i = 0; i < 2; i++) {
      await page
        .getByLabel("Party declaration", { exact: true })
        .fill(inputs[i]);
      await page.getByRole("button", { name: "Tell the GM" }).click();
      await until(
        () =>
          f.repo.db
            .prepare(
              "SELECT COUNT(*) n FROM phase7_shared_batches WHERE kind='conversation' AND status IN ('complete','provider_error')",
            )
            .get().n ===
          i + 1,
      );
      const row = f.repo.db
        .prepare(
          "SELECT * FROM phase7_shared_batches WHERE kind='conversation' ORDER BY rowid DESC LIMIT 1",
        )
        .get();
      const packet = JSON.parse(row.packet_json);
      assert.equal(row.status, "complete", packet.providerError?.message);
      assert.equal(packet.input, inputs[i]);
      assert.equal(packet.providerDiagnostics.status, "succeeded");
      assert.equal(packet.providerDiagnostics.attempted, true);
      assert.ok(packet.providerDiagnostics.providerRequestId);
      assert.ok(row.text.length > 150);
      assert.equal(
        row.text.includes("Describe what you do, roll normally"),
        false,
      );
      await page
        .getByRole("log")
        .getByText(row.text, { exact: true })
        .waitFor();
      replies.push(row.text);
    }
    const audited = readFileSync(callLog, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(audited.length, 2);
    for (let i = 0; i < 2; i++) {
      const a = audited[i];
      assert.equal(a.controlled, !live);
      assert.equal(a.httpStatus, 200);
      assert.equal(a.exactPlayerMessage, true);
      assert.equal(a.currentLocation, true);
      assert.equal(a.currentSheet, true);
      assert.equal(a.priorNarration, true);
      assert.equal(
        a.replyHash,
        createHash("sha256").update(replies[i]).digest("hex"),
      );
    }
    assert.deepEqual(mechanics(f.repo.get(f.id).session), before);
    await page.reload();
    await page
      .getByRole("log")
      .getByText(replies[1], { exact: true })
      .waitFor();
    await page.goto("about:blank");
    await stop();
    await start();
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page
      .getByRole("log")
      .getByText(replies[1], { exact: true })
      .waitFor();
    assert.deepEqual(mechanics(f.repo.get(f.id).session), before);
    assert.equal(readFileSync(callLog, "utf8").trim().split("\n").length, 2);
    const output = process.env.RAVENLAND_BROWSER_ARTIFACT_DIR;
    if (output) {
      mkdirSync(output, { recursive: true });
      await page
        .getByRole("log")
        .getByText(replies[1], { exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(
          output,
          (live ? "live" : "controlled") + "-narration-desktop.png",
        ),
      });
    }
    // No paid call is needed for the configuration-error acceptance, even in live mode.
    await page.goto("about:blank");
    await stop();
    await start(true);
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    await page
      .getByLabel("Party declaration", { exact: true })
      .fill("Describe the stars above camp.");
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "OPENAI_API_KEY is missing" })
      .waitFor();
    assert.equal(readFileSync(callLog, "utf8").trim().split("\n").length, 2);
    assert.equal(
      f.repo.get(f.id).session.messages.at(-1).provider,
      "application",
    );
    assert.deepEqual(mechanics(f.repo.get(f.id).session), before);
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        liveProvider: live,
        controlledProvider: !live,
        providerCalls: 2,
        requests: audited.map((a) => ({
          providerRequestId: a.providerRequestId,
          contextBytes: a.contextBytes,
          sourceExcerpts: a.sourceExcerpts,
          replyLength: a.replyLength,
        })),
        verbatimDisplay: true,
        secondTurn: true,
        refresh: true,
        restart: true,
        mechanicsUnchanged: true,
        missingKeyVisible: true,
      }),
    );
  } finally {
    await browser?.close();
    await stop();
    f.close();
    rmSync(folder, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

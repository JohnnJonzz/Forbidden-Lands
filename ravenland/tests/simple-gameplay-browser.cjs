process.env.RAVENLAND_SIMPLE_FIXTURE_ONLY = "1";
const { simpleFixture } = require("./simple-gameplay.integration.ts"),
  { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { readFileSync, existsSync, mkdirSync } = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  net = require("node:net");
(async () => {
  const f = await simpleFixture(),
    log = path.join(f.root, "model.jsonl"),
    root = path.resolve(__dirname, "..");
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
      OPENAI_API_KEY: "controlled-no-network",
      RAVENLAND_AI_MODE: "openai",
      RAVENLAND_SIMPLE_MODEL_LOG: log,
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/phase72-runtime.mjs"))
          .href,
    };
    delete env.RAVENLAND_LOCAL_RUNTIME_KEY;
    server = spawn(
      process.execPath,
      ["scripts/dev-local.mjs", "--port", String(port)],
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
    let page = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
      }),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", async (r) => {
      if (r.request().method() === "POST" && !r.ok())
        console.error("HTTP failure", r.url(), r.status(), await r.text());
    });
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page
      .getByRole("button", { name: "Tell the GM", exact: true })
      .waitFor();
    for (const label of [
      "Optional activity planner",
      "Complete Quarter-Day",
      "Reconcile saved Food and Water receipts",
    ])
      assert.equal(await page.getByText(label, { exact: true }).count(), 0);
    async function tell(text, expected) {
      await page.getByLabel("Party declaration", { exact: true }).fill(text);
      await page
        .getByRole("button", { name: "Tell the GM", exact: true })
        .click();
      await until(() =>
        f.repo
          .get(f.id)
          .session.messages.some(
            (m) => m.role === "gm" && m.text.includes(expected),
          ),
      );
      await until(
        async () =>
          (await page
            .getByLabel("Party declaration", { exact: true })
            .inputValue()) === "",
      );
    }
    await tell("Introduce the scene.", "abandoned hut");
    await page
      .getByAltText("Scene selected from the campaign image library")
      .first()
      .waitFor();
    await tell("Elyanna investigates the abandoned hut.", "Scouting roll");
    const sheet = await browser.newPage();
    await sheet.goto(url + "/campaigns/" + f.id + "/characters/nerys");
    const frame = sheet.frameLocator("iframe");
    await frame.getByLabel("Roll type", { exact: true }).waitFor();
    assert.equal(
      await frame.getByLabel("Linked procedure", { exact: true }).isVisible(),
      false,
    );
    await frame
      .getByRole("button", { name: "Stage Scouting dice", exact: true })
      .click();
    await frame.locator("#btn-roll-pool").click();
    await until(() => f.repo.get(f.id).session.dice.length === 1);
    await tell(
      "Interpret Elyanna’s saved Scouting result.",
      "raven-marked stone",
    );
    // A memory proposal is not approved canon. Verify the existing review workflow remains optional.
    await page.getByRole("button", { name: "Table GM", exact: true }).click();
    await page
      .getByLabel("GM ruling reason")
      .fill("A short chill, then warmed beside the camp fire.");
    await page
      .getByLabel("Condition character", { exact: true })
      .selectOption("pip");
    await page.getByLabel("Condition", { exact: true }).selectOption("cold");
    await page.getByLabel("Condition present", { exact: true }).check();
    const applied = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/gameplay/simple") &&
        r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Apply condition ruling" }).click();
    const appliedResponse = await applied;
    assert.equal(appliedResponse.ok(), true, await appliedResponse.text());
    await until(
      () =>
        f.repo.get(f.id).session.characters.find((c) => c.id === "pip").sheet[
          "cond-cold"
        ] === true,
    );
    await page.getByLabel("Condition present", { exact: true }).uncheck();
    await page.getByRole("button", { name: "Apply condition ruling" }).click();
    await until(
      () =>
        f.repo.get(f.id).session.characters.find((c) => c.id === "pip").sheet[
          "cond-cold"
        ] === false,
    );
    await page
      .getByRole("button", { name: "Advance Quarter-Day", exact: true })
      .click();
    await until(() => f.repo.get(f.id).session.campaign.quarter === "Day");
    await page.getByRole("button", { name: "Journal", exact: true }).click();
    await page
      .getByRole("heading", { name: /Journal/ })
      .first()
      .waitFor();
    await page
      .locator("summary")
      .filter({ hasText: "Quiet memory review" })
      .click();
    await page
      .getByLabel("Knowledge review reason", { exact: true })
      .fill("The saved investigation established this discovery.");
    await page
      .getByRole("button", { name: "Approve memory", exact: true })
      .first()
      .click();
    await until(
      () =>
        f.repo.db
          .prepare(
            "SELECT COUNT(*) n FROM campaign_memories WHERE status='approved'",
          )
          .get().n > 0,
    );
    await page
      .getByRole("button", { name: "Conversation", exact: true })
      .click();
    await tell("Continue the scene now.", "It is Day");
    const before = f.repo.get(f.id).session;
    await sheet.close();
    await page.close();
    await stop();
    await start();
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page
      .getByRole("button", { name: "Tell the GM", exact: true })
      .waitFor();
    await tell(
      "What happened at the hut?",
      "You discovered a raven-marked stone",
    );
    assert.equal(f.repo.get(f.id).session.campaign.quarter, "Day");
    assert.equal(f.repo.get(f.id).session.campaign.hex, "V09");
    assert.equal(f.repo.get(f.id).session.dice.length, 1);
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_roll_requests").get().n,
      0,
    );
    assert.ok(
      f.repo.db.prepare("SELECT COUNT(*) n FROM campaign_memories").get().n > 0,
    );
    const requests = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.ok(requests.every((r) => r.simpleMode));
    assert.ok(
      requests.at(-1).memories > 0 &&
        f.repo.db.prepare("SELECT COUNT(*) n FROM campaign_memories").get().n >
          0,
    );
    assert.equal(requests.at(-1).clock.quarter, "Day");
    assert.equal(requests.at(-1).history, 1);
    await until(
      async () =>
        !(await page
          .getByRole("button", { name: "Tell the GM", exact: true })
          .isDisabled()) ||
        (await page
          .getByLabel("Party declaration", { exact: true })
          .inputValue()) === "",
    );
    const unchanged = structuredClone(f.repo.get(f.id)),
      v = await (
        await page.request.get(url + "/api/gameplay?campaignId=" + f.id)
      ).json();
    const common = {
      campaignId: f.id,
      actorId: f.actor,
      runId: v.run.id,
      operationId: require("node:crypto").randomUUID(),
    };
    for (const [route, body] of [
      [
        "/api/gameplay",
        {
          ...common,
          type: "plan",
          campaignRevision: v.campaignRevision,
          activityRevision: null,
          assignments: v.party.map((c) => ({
            characterId: c.id,
            activity: "Rest",
            description: "",
          })),
        },
      ],
      [
        "/api/gameplay/quarter",
        {
          ...common,
          operation: "complete",
          revision: v.campaignRevision,
          activityId: null,
        },
      ],
      [
        "/api/gameplay/shared",
        {
          ...common,
          operation: "reconcile-resources",
          reason: "An old procedural control must not act.",
        },
      ],
      [
        "/api/gameplay/rolls",
        {
          ...common,
          operation: "recheck",
          activityId: v.run.id,
          requestId: null,
          revision: null,
        },
      ],
    ]) {
      const denied = await page.request.post(url + route, { data: body });
      assert.equal(denied.ok(), false);
      assert.match(
        (await denied.json()).error,
        /disabled|Only normal unlinked/,
      );
    }
    assert.deepEqual(f.repo.get(f.id), unchanged);
    const out =
      process.env.RAVENLAND_BROWSER_ARTIFACT_DIR ||
      path.join(f.root, "screens");
    mkdirSync(out, { recursive: true });
    await page
      .locator(".phase7-conversation .message")
      .last()
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(out, "controlled-simple-desktop.png"),
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .locator(".phase7-conversation .message")
      .last()
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(out, "controlled-simple-mobile.png"),
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        controlledProvider: true,
        liveProvider: false,
        scene: true,
        investigation: true,
        sheetRoll: true,
        savedResult: true,
        directCondition: true,
        quarterOnce: true,
        memoryPersisted: true,
        restart: true,
        providerCalls: requests.length,
        manualPlanner: false,
        disabledEndpoints: true,
        sceneImage: true,
      }),
    );
  } catch (e) {
    console.error(logs.slice(-5000));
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

const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  {
    mkdtempSync,
    rmSync,
    writeFileSync,
    readFileSync,
    mkdirSync,
    existsSync,
  } = require("node:fs"),
  path = require("node:path"),
  { tmpdir } = require("node:os"),
  net = require("node:net"),
  { pathToFileURL } = require("node:url");
const {
  requests: rollRequests,
  putRequest,
} = require("../src/server/gameplay/roll-store.ts");
const { stationaryFixture } = require("./phase7c-fixture.ts");
(async () => {
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-7c1-browser-")),
    f = await stationaryFixture(folder),
    control = path.join(folder, "dice.json"),
    models = path.join(folder, "models.log");
  writeFileSync(control, JSON.stringify({ value: 6 }));
  const port = await new Promise((r) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const n = s.address().port;
        s.close(() => r(n));
      });
    }),
    url = "http://127.0.0.1:" + port;
  let server,
    browser,
    logs = "";
  const errors = [],
    requests = [];
  const output =
    process.env.RAVENLAND_BROWSER_ARTIFACT_DIR || path.join(folder, "screens");
  mkdirSync(output, { recursive: true });
  async function until(fn) {
    for (let i = 0; i < 300; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 120));
    }
    throw Error("Timed out " + logs.slice(-2500));
  }
  async function start() {
    const env = {
      ...process.env,
      RAVENLAND_TEST_DICE_FILE: control,
      RAVENLAND_TEST_MODEL_LOG: models,
      OPENAI_API_KEY: "controlled-transport-never-sent-to-network",
      RAVENLAND_AI_MODE: "openai",
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/phase7c-runtime.mjs"))
          .href,
    };
    server = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/dev-phase7.ts",
        "--directory",
        f.p.root,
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
  const value = (n) => writeFileSync(control, JSON.stringify({ value: n }));
  const cold = (id) =>
    rollRequests(f.repo, f.id).find(
      (r) =>
        r.procedure === "cold" &&
        r.characterId === id &&
        r.status !== "superseded",
    );
  try {
    let rec = f.repo.get(f.id);
    const blanketId = require("node:crypto").randomUUID();
    rec.session.characters.find((c) => c.id === "pip").sheet[
      "skill-endurance"
    ] = "1";
    rec.session.characters.find((c) => c.id === "brom").sheet.gear = [
      {
        itemId: blanketId,
        item: "Blanket",
        quantity: "1",
        weight: "Light",
        notes: "",
      },
    ];
    f.repo.update(f.id, rec.revision, rec.session);
    f.plan();
    f.roll("camp", 2);
    f.roll("camp", 2, "push");
    f.roll("camp-mishap", 33);
    f.roll("forage");
    f.roll("watch");
    const initialDice = structuredClone(f.repo.get(f.id).session.dice),
      parent = cold("pip").dependencyId;
    const invalid = cold("pip");
    invalid.expression = null;
    invalid.status = "awaiting_roll";
    invalid.review =
      "Record actual Endurance (skill-endurance), then Recheck sheet and sources.";
    putRequest(f.repo, invalid);
    await start();
    browser = await chromium.launch({
      headless: true,
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    let page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    async function sheet(id, mobile = false) {
      const p = await browser.newPage({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 },
      });
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(
        url +
          "/campaigns/" +
          f.id +
          "/characters/" +
          id +
          "?request=" +
          cold(id).id,
      );
      const frame = p.frameLocator("iframe");
      await frame
        .getByRole("combobox", { name: "Linked procedure", exact: true })
        .waitFor();
      await frame
        .getByRole("combobox", { name: "Linked procedure", exact: true })
        .selectOption(cold(id).id);
      return { page: p, frame };
    }
    const rose = await sheet("pip", true);
    assert.equal(await rose.frame.locator("#btn-roll-pool").isDisabled(), true);
    assert.doesNotMatch(
      await rose.frame.locator("#phase7-procedure-caption").innerText(),
      /undefined/,
    );
    const denied = await rose.page.evaluate(
      async ({ id, q, run }) => {
        const response = await fetch("/api/gameplay/rolls", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            campaignId: id,
            activityId: q.activityId,
            actorId: q.characterId,
            runId: run,
            operationId: crypto.randomUUID(),
            operation: "roll",
            requestId: q.id,
            revision: q.revision,
          }),
        });
        return { status: response.status, body: await response.json() };
      },
      { id: f.id, q: cold("pip"), run: f.command().runId },
    );
    assert.equal(denied.status, 409);
    assert.equal(denied.body.code, "procedure_not_ready");
    assert.match(denied.body.error, /Endurance/);
    await rose.frame.locator("#phase7-roll-modifiers > summary").click();
    await rose.frame
      .getByRole("button", { name: "Recheck Cold request", exact: true })
      .click();
    await until(async () => cold("pip").expression?.kind === "pool");
    await until(
      async () => await rose.frame.locator("#btn-roll-pool").isEnabled(),
    );
    assert.equal(cold("pip").dependencyId, parent);
    assert.deepEqual(f.repo.get(f.id).session.dice, initialDice);
    assert.match(
      await rose.frame.locator("#phase7-procedure-caption").innerText(),
      /Cold Exposure.*Endurance.*strength/,
    );
    // A definite pool rejection must allow correction in this same window.
    await rose.frame.locator(".pool-adjustments > summary").click();
    await rose.frame.locator("#pool-gear").fill("1");
    const countBeforeReject = f.repo.get(f.id).session.dice.length;
    await rose.frame.locator("#btn-roll-pool").click();
    await rose.frame
      .locator("#dice-summary")
      .getByText(/selected dice differ from the verified/)
      .waitFor();
    assert.equal(f.repo.get(f.id).session.dice.length, countBeforeReject);
    await rose.frame.locator("#pool-gear").fill("0");
    await until(
      async () => await rose.frame.locator("#btn-roll-pool").isEnabled(),
    );
    writeFileSync(
      control,
      JSON.stringify({ value: 2, sequence: [1, 2, 2, 2] }),
    );
    await rose.frame.locator("#btn-roll-pool").click();
    await until(async () => cold("pip").status === "awaiting_push_decision");
    const original = structuredClone(
      f.repo
        .get(f.id)
        .session.dice.find((d) => d.id === cold("pip").savedRollId).original,
    );
    value(6);
    await rose.frame.locator("#btn-push").click();
    await until(async () => cold("pip").status === "resolved");
    const pushed = f.repo
      .get(f.id)
      .session.dice.find((d) => d.id === cold("pip").savedRollId);
    assert.deepEqual(pushed.original, original);
    assert.equal(pushed.result.attributeDamage, 1);
    assert.equal(pushed.result.willpower, 1);
    await rose.page.screenshot({
      path: path.join(output, "phase7c1-cold-push-mobile.png"),
      fullPage: false,
    });
    const edrus = await sheet("brom");
    await edrus.frame.locator("#phase7-roll-modifiers > summary").click();
    await edrus.frame
      .getByLabel("Modifier classification", { exact: true })
      .selectOption("situational");
    await edrus.frame
      .getByLabel("Protective item", { exact: true })
      .selectOption(blanketId);
    await edrus.frame
      .getByLabel("Modifier explanation", { exact: true })
      .fill(
        "Edrus wraps himself in his blanket; +1 Skill Die for this Cold check.",
      );
    await edrus.frame
      .getByRole("button", {
        name: "Authorize modifier for this roll",
        exact: true,
      })
      .click();
    await until(async () => cold("brom").scopedModifiers.length === 1);
    await until(async () =>
      /situational skill \+1/.test(
        await edrus.frame
          .getByLabel("Verified and final roll pool")
          .innerText(),
      ),
    );
    assert.equal(cold("brom").expression.gear, 0);
    value(6);
    await edrus.frame.locator("#btn-roll-pool").click();
    await until(async () => cold("brom").status === "resolved");
    const grogahx = await sheet("ilva");
    await grogahx.frame
      .getByLabel("Roll type", { exact: true })
      .selectOption("Skill Pool");
    await grogahx.frame
      .getByRole("button", { name: "Stage Endurance dice", exact: true })
      .click();
    // Staging an exact pool may select its request; explicitly choose miscellaneous.
    await grogahx.frame
      .getByLabel("Linked procedure", { exact: true })
      .selectOption("");
    await grogahx.frame.locator("#btn-roll-pool").click();
    await until(async () =>
      f.repo
        .get(f.id)
        .session.dice.some(
          (d) =>
            d.characterId === "ilva" &&
            d.result.skill === "Endurance" &&
            !d.phase7.requestId,
        ),
    );
    await grogahx.frame
      .getByLabel("Linked procedure", { exact: true })
      .selectOption(cold("ilva").id);
    await grogahx.frame
      .locator("#phase7-dice-history")
      .evaluate((e) => (e.open = true));
    await grogahx.frame
      .getByRole("button", {
        name: "Link existing Endurance roll to Cold check",
        exact: true,
      })
      .waitFor();
    await grogahx.frame
      .getByRole("checkbox", {
        name: "Review compatible saved-roll link",
        exact: true,
      })
      .check();
    await grogahx.frame
      .getByRole("button", {
        name: "Link existing Endurance roll to Cold check",
        exact: true,
      })
      .click();
    await until(async () => cold("ilva").status === "resolved");
    const elyanna = await sheet("nerys");
    await elyanna.frame.locator("#btn-roll-pool").click();
    await until(async () => cold("nerys").status === "resolved");
    assert.equal(existsSync(models) ? readFileSync(models, "utf8") : "", "");
    await page.reload();
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    await page.getByText("Encounter disposition", { exact: true }).click();
    await page
      .getByLabel(
        "I explicitly waive only this current encounter check for synthetic testing.",
      )
      .check();
    await page
      .getByRole("button", { name: "Record synthetic encounter waiver" })
      .click();
    await until(
      async () =>
        await page
          .getByRole("button", { name: "Complete Quarter-Day", exact: true })
          .isEnabled(),
    );
    await page
      .getByLabel("Party declaration", { exact: true })
      .fill("Return to camp and complete the Evening quarter-day.");
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await until(
      async () => f.repo.get(f.id).session.campaign.quarter === "Night",
    );
    await until(
      async () =>
        existsSync(models) &&
        readFileSync(models, "utf8").trim().split("\n").length === 1,
    );
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get().n,
      1,
    );
    assert.equal(f.repo.get(f.id).session.journal.length, 1);
    await until(async () =>
      /Night/.test(await page.locator(".sidebar .world-data").innerText()),
    );
    await page.locator(".main-column").evaluate((e) => (e.scrollTop = 0));
    await page.screenshot({
      path: path.join(output, "phase7c1-cold-complete-desktop.png"),
      fullPage: false,
    });
    const before = structuredClone(f.repo.get(f.id));
    await page.reload();
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    assert.deepEqual(f.repo.get(f.id), before);
    await Promise.all(
      [page, rose.page, edrus.page, grogahx.page, elyanna.page].map((p) =>
        p.close(),
      ),
    );
    await stop();
    await start();
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    assert.deepEqual(f.repo.get(f.id), before);
    assert.equal(readFileSync(models, "utf8").trim().split("\n").length, 1);
    assert.deepEqual(errors, []);
    console.log(
      "PASS C.1 desktop/mobile Chromium: legacy null Cold repair, four correct Endurance pools, original/Push/WP preserved, authorized blanket Skill modifier, reviewed existing-roll link, one Evening→Night receipt/Journal/narration, reload/restart persistence. Controlled SDK transport; zero paid AI calls.",
    );
  } catch (e) {
    console.error(logs.slice(-4000));
    throw e;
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

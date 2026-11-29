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
const { stationaryFixture } = require("./phase7c-fixture.ts");
(async () => {
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-7c-browser-")),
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
  try {
    await start();
    browser = await chromium.launch({
      headless: true,
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    let page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", async (r) => {
      if (
        r.url().endsWith("/api/gameplay/conversation") ||
        r.url().endsWith("/api/gameplay/quarter")
      ) {
        const v = await r.json().catch(() => ({}));
        console.log("conversation", r.status(), v.text ?? v.error ?? "");
      }
    });
    page.on("request", (r) => {
      if (r.url().includes("/api/")) requests.push(new URL(r.url()).pathname);
    });
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page
      .getByLabel("Party declaration", { exact: true })
      .fill(
        "Edrus makes camp, Grogahx forages, Rose keeps watch, and Elyanna rests.",
      );
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await page.getByRole("region", { name: "Quarter resolution" }).waitFor();
    await until(async () => f.all().length === 3);
    async function sheet(char) {
      const p = await browser.newPage({
        viewport: { width: 1280, height: 1000 },
      });
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(url + "/campaigns/" + f.id + "/characters/" + char);
      const frame = p.frameLocator("iframe");
      await frame
        .getByRole("combobox", { name: "Roll type", exact: true })
        .waitFor();
      await frame.locator("body").evaluate(() => {
        Math.random = () => {
          throw Error("No local Phase 7 dice generation allowed");
        };
      });
      assert.equal(
        await p
          .getByText("Universal Dice Tray · miscellaneous rolls", {
            exact: true,
          })
          .count(),
        0,
      );
      return { page: p, frame };
    }
    const edrus = await sheet("brom");
    value(6);
    await edrus.frame.locator("#btn-roll-pool").click();
    await until(async () => f.find("camp").status === "resolved");
    const grogahx = await sheet("ilva");
    await grogahx.frame.locator("#btn-roll-pool").click();
    await until(async () => f.find("forage").status === "resolved");
    const rose = await sheet("pip");
    await rose.frame
      .getByRole("button", { name: "Stage Scouting dice", exact: true })
      .click();
    await rose.frame.locator("#btn-roll-pool").click();
    await until(async () => f.find("watch").status === "resolved");
    assert.equal(existsSync(models) ? readFileSync(models, "utf8") : "", "");
    assert.equal(f.repo.get(f.id).session.campaign.quarter, "Evening");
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
    await page
      .getByTestId("current-quarter")
      .filter({ hasText: "Night" })
      .waitFor();
    await until(
      async () =>
        await page
          .locator(".sidebar .world-data")
          .innerText()
          .then((s) => s.includes("Night")),
    );
    await until(
      async () =>
        f.repo.db
          .prepare("SELECT status FROM phase7_transition_narrations")
          .get()?.status === "complete",
    );
    assert.equal(readFileSync(models, "utf8").trim().split("\n").length, 1);
    assert.equal(f.repo.get(f.id).session.journal.length, 1);
    assert.equal(f.repo.get(f.id).session.campsites.length, 1);
    assert.equal(f.repo.get(f.id).session.activityState.provisions.length, 2);
    await page.locator(".main-column").evaluate((el) => (el.scrollTop = 0));
    await page.screenshot({
      path: path.join(output, "phase7c-evening-to-night.png"),
      fullPage: false,
    });
    await page.reload();
    await page
      .getByTestId("current-quarter")
      .filter({ hasText: "Night" })
      .waitFor();
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get().n,
      1,
    );
    // Unlinked utility dice reuse the same roller and Results area after completion.
    await grogahx.page.reload();
    await grogahx.frame
      .getByRole("combobox", { name: "Roll type", exact: true })
      .waitFor();
    for (const expr of ["D6", "D66", "D8", "D10", "D12", "D20", "Custom"]) {
      value(expr === "D66" ? 3 : 4);
      await grogahx.frame
        .getByRole("combobox", { name: "Roll type", exact: true })
        .selectOption(expr);
      if (expr === "Custom")
        await grogahx.frame
          .getByRole("textbox", { name: "Custom dice expression", exact: true })
          .fill("2D6+1");
      const count = f.repo.get(f.id).session.dice.length;
      await grogahx.frame.locator("#btn-roll-pool").click();
      await until(
        async () => f.repo.get(f.id).session.dice.length === count + 1,
      );
      assert.equal(await grogahx.frame.locator("#btn-push").isEnabled(), false);
    }
    await grogahx.frame
      .getByRole("button", { name: "Stage Survival dice", exact: true })
      .click();
    await grogahx.frame.locator(".pool-adjustments > summary").click();
    await grogahx.frame.locator("#pool-skill").fill("-2");
    await grogahx.frame
      .getByRole("button", { name: "Artifact D8 slot 1", exact: true })
      .click();
    value(6);
    const poolCount = f.repo.get(f.id).session.dice.length;
    await grogahx.frame.locator("#btn-roll-pool").click();
    await until(
      async () => f.repo.get(f.id).session.dice.length === poolCount + 1,
    );
    const artifact = f.repo.get(f.id).session.dice.at(-1);
    assert.equal(artifact.result.negativeSkill, true);
    assert.equal(artifact.result.artifacts[0].sides, 8);
    await grogahx.page.setViewportSize({ width: 390, height: 844 });
    await grogahx.page.screenshot({
      path: path.join(output, "phase7c-unified-roller-mobile.png"),
      fullPage: false,
    });
    assert.equal(
      await grogahx.page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    // Explicit baseline/reset preserves books and returns to the exact original Evening.
    await page.getByText("Development Testing", { exact: true }).click();
    await page
      .getByRole("button", {
        name: "Create Fresh Synthetic Test Baseline",
        exact: true,
      })
      .click();
    const preview = page.getByRole("region", { name: "Reset preview" });
    await preview.getByRole("checkbox").check();
    await preview
      .getByRole("button", {
        name: "Confirm Create Fresh Synthetic Test Baseline",
        exact: true,
      })
      .click();
    await until(
      async () => f.repo.get(f.id).session.campaign.quarter === "Evening",
    );
    await page
      .getByTestId("current-quarter")
      .filter({ hasText: "Evening" })
      .waitFor();
    await page
      .getByLabel("Party declaration", { exact: true })
      .fill(
        "Edrus makes camp, Grogahx forages, Rose keeps watch, and Elyanna rests.",
      );
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await until(
      async () =>
        f
          .all()
          .filter(
            (q) =>
              q.status !== "superseded" &&
              q.activityId === f.find("camp")?.activityId,
          ).length === 3,
    );
    // Source-backed failure, Push, linked duration and reviewed void on the actual sheet.
    await grogahx.page.reload();
    await grogahx.frame
      .getByRole("combobox", { name: "Roll type", exact: true })
      .waitFor();
    value(2);
    await grogahx.frame.locator("#btn-roll-pool").click();
    await until(
      async () => f.find("forage").status === "awaiting_push_decision",
    );
    await grogahx.page
      .getByRole("button", { name: "Push", exact: true })
      .click();
    await until(
      async () => f.find("forage-mishap")?.status === "awaiting_roll",
    );
    value(3);
    await grogahx.frame
      .getByRole("combobox", { name: "Roll type", exact: true })
      .selectOption("D6");
    const miscBefore = f.repo.get(f.id).session.dice.length;
    await grogahx.frame.locator("#btn-roll-pool").click();
    await until(
      async () => f.repo.get(f.id).session.dice.length === miscBefore + 1,
    );
    assert.equal(f.find("forage-mishap").savedRollId, null);
    await grogahx.frame
      .getByRole("combobox", { name: "Linked procedure", exact: true })
      .selectOption(f.find("forage-mishap").id);
    await grogahx.frame
      .locator("#phase7-dice-history")
      .evaluate((el) => (el.open = true));
    await grogahx.frame
      .getByRole("checkbox", {
        name: "Review compatible saved-roll link",
        exact: true,
      })
      .check();
    await grogahx.frame
      .getByRole("button", {
        name: "Link saved roll to selected procedure",
        exact: true,
      })
      .click();
    await until(async () => !!f.find("forage-duration"));
    value(4);
    await grogahx.frame
      .getByRole("combobox", { name: "Linked procedure", exact: true })
      .selectOption(f.find("forage-duration").id);
    await grogahx.frame.locator("#btn-roll-pool").click();
    await until(
      async () =>
        f.repo.get(f.id).session.characters.find((c) => c.id === "ilva").sheet
          .injuries?.length === 1,
    );
    await grogahx.frame
      .getByRole("button", { name: "Correct / Void Injury", exact: true })
      .waitFor()
      .catch(async (e) => {
        console.log(
          "injury-render-debug",
          await grogahx.frame.locator("body").evaluate(() => ({
            mode: document.body.dataset.embedMode,
            injuries: app.injuries,
            records: document.querySelectorAll("#injury-records article")
              .length,
            buttons: document.querySelectorAll(".phase7-injury-review").length,
            callback: !!app.phase7InjuryButtons,
            errors: document.querySelector("#save-status")?.textContent,
          })),
        );
        throw e;
      });
    await grogahx.frame
      .getByRole("button", { name: "Correct / Void Injury", exact: true })
      .click();
    const injury = grogahx.page.getByRole("dialog", {
      name: "Correct or void injury",
    });
    await injury
      .getByLabel("Operation", { exact: true })
      .waitFor()
      .catch(async (e) => {
        console.log(
          "injury-dialog-debug",
          await grogahx.page.locator("body").innerText(),
        );
        throw e;
      });
    await injury.getByLabel("Operation", { exact: true }).selectOption("void");
    await injury.getByRole("checkbox").check();
    await injury.getByRole("button", { name: "Confirm injury void" }).click();
    await until(
      async () =>
        f.repo.get(f.id).session.characters.find((c) => c.id === "ilva").sheet
          .injuries[0].status === "voided",
    );
    await grogahx.page.screenshot({
      path: path.join(output, "phase7c-injury-void-mobile.png"),
      fullPage: false,
    });
    const state = f.repo.get(f.id);
    await page.close();
    await edrus.page.close();
    await rose.page.close();
    await grogahx.page.close();
    await stop();
    await start();
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    assert.deepEqual(f.repo.get(f.id), state);
    assert.equal(readFileSync(models, "utf8").trim().split("\n").length, 1);
    assert.equal(
      requests.some((p) =>
        [
          "/api/gm",
          "/api/journey",
          "/api/quarter-resolution",
          "/api/combat",
          "/api/dice",
        ].includes(p),
      ),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS Phase 7.0C Chromium desktop/mobile: actual Evening→Night commit, one controlled SDK transition call, zero dice calls; unified linked pools and D6/D66/D8/D10/D12/D20/custom, source-backed injury/duration and reviewed void, post-completion reset, pending restart and no legacy controller. Artifacts " +
        output,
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

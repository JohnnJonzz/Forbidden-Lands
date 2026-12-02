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
const { sharedFixture } = require("./shared-play-fixture.ts");
(async () => {
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-7c2-browser-")),
    f = await sharedFixture(folder),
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
    const { ImageLibrary } = require("../src/server/images/library.ts");
    const sharp = require("sharp");
    const png = await sharp({
      create: { width: 8, height: 8, channels: 4, background: "#253123" },
    })
      .png()
      .toBuffer();
    const image = await new ImageLibrary(f.repo, f.p.images).upload(
      f.id,
      { bytes: png, type: "image/png", name: "Existing camp scene" },
      "Terrain",
    );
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
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("button", { name: "Tell the GM" }).waitFor();
    await page.getByRole("region", { name: "Shared dice history" }).waitFor();
    await page
      .getByRole("button", { name: "Rules Library", exact: true })
      .click();
    await page.getByRole("button",{name:"Manage documents and custom rules",exact:true}).click();
    await page.getByRole("heading", { name: "Uploaded documents" }).waitFor();
    assert.equal(
      await page
        .getByLabel("Sourcebook administrator token", { exact: true })
        .count(),
      0,
    );
    await page
      .getByText("Forbidden Lands Players Handbook", { exact: true })
      .first()
      .waitFor();
    await page
      .getByRole("button", { name: "Image Library", exact: true })
      .click();
    await page.getByText("Existing camp scene", { exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Show scene image", exact: true })
      .click();
    await until(async () =>
      f.repo
        .get(f.id)
        .session.messages.some((m) => m.sceneImageId === image.id),
    );
    await page
      .getByRole("button", { name: "Conversation", exact: true })
      .click();
    await page.locator(".phase7-conversation").getByText("Show the selected campaign artwork: Existing camp scene",{exact:true}).first().waitFor();
    await page
      .getByLabel("Party declaration", { exact: true })
      .fill(
        "Edrus makes camp, Grogahx forages, Rose keeps watch, and Elyanna rests.",
      );
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await until(async () => f.find("camp"));
    async function sheet(id, mobile = false) {
      const p = await browser.newPage({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 },
      });
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(url + "/campaigns/" + f.id + "/characters/" + id);
      p.on("response", async (r) => {
        if (r.request().method() === "POST" && !r.ok())
          console.log("HTTP failure", r.status(), await r.text());
      });
      const frame = p.frameLocator("iframe");
      await frame.getByLabel("Roll type", { exact: true }).waitFor();
      assert.equal(
        await frame.getByLabel("Linked procedure", { exact: true }).isVisible(),
        false,
      );
      return { page: p, frame };
    }
    const sheets = {};
    for (const id of ["brom", "ilva", "pip", "nerys"])
      sheets[id] = await sheet(id, id === "pip");
    const rose = sheets.pip;
    await rose.frame
      .getByRole("button", { name: "Stage Endurance dice", exact: true })
      .click();
    await rose.frame.locator(".pool-adjustments > summary").click();
    await rose.frame.locator("#pool-gear").fill("1");
    value(2);
    await rose.frame.locator("#btn-roll-pool").click();
    await until(async () =>
      (f.repo.get(f.id).session.dice ?? []).some(
        (d) => d.result.skill === "Endurance",
      ),
    );
    value(6);
    await rose.frame.locator("#btn-push").click();
    await until(
      async () =>
        f.repo
          .get(f.id)
          .session.dice?.find((d) => d.result.skill === "Endurance")?.result
          .pushed,
    );
    for (const [id, skill] of [
      ["brom", "Survival"],
      ["ilva", "Survival"],
      ["pip", "Scouting"],
    ]) {
      const sh = sheets[id];
      await sh.frame
        .getByRole("button", { name: "Stage " + skill + " dice", exact: true })
        .click();
      await sh.frame.locator("#btn-roll-pool").click();
      await until(
        async () =>
          f.find(id === "brom" ? "camp" : id === "ilva" ? "forage" : "watch")
            .status === "resolved",
      );
    }
    await until(
      async () =>
        f.repo.db
          .prepare(
            "SELECT COUNT(*) n FROM phase7_shared_batches WHERE kind='rolls' AND status='complete'",
          )
          .get().n === 1,
    );
    assert.equal(readFileSync(models, "utf8").trim().split("\n").length, 1);
    await page
      .getByRole("button", { name: "Complete Quarter-Day", exact: true })
      .click();
    await until(
      async () => f.repo.get(f.id).session.campaign.quarter === "Night",
    );
    await page
      .getByTestId("current-quarter")
      .filter({ hasText: "Night" })
      .waitFor();
    await page
      .getByLabel("Party declaration", { exact: true })
      .fill("The party sleeps.");
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await until(
      async () =>
        f.repo.db
          .prepare("SELECT current_activity_id FROM phase7_campaigns")
          .get().current_activity_id !== null,
    );
    value(2);
    for (const id of ["brom", "ilva", "pip", "nerys"])
      for (const resource of ["food", "water"]) {
        const sh = sheets[id];
        await sh.frame
          .locator("#res-" + resource)
          .locator("..")
          .getByRole("button")
          .click();
        await until(async () =>
          f.repo.db
            .prepare(
              "SELECT 1 FROM phase7_shared_consumption WHERE character_id=? AND resource=?",
            )
            .get(id, resource),
        );
        assert.equal(
          f.repo.get(f.id).session.characters.find((c) => c.id === id).sheet[
            "res-" + resource
          ],
          "D6",
        );
      }
    await until(
      async () =>
        f.repo.db
          .prepare(
            "SELECT COUNT(*) n FROM phase7_shared_batches WHERE kind='rolls' AND status='complete'",
          )
          .get().n === 2,
    );
    assert.equal(
      f.all().filter((q) => q.procedure.startsWith("daily-")).length,
      0,
    );
    assert.equal(f.repo.get(f.id).session.dice.length, 12); // Endurance + three activities + eight resources.
    await page.locator(".main-column").evaluate((el) => (el.scrollTop = 0));
    await page.screenshot({
      path: path.join(output, "phase7c2-shared-history-desktop.png"),
      fullPage: false,
    });
    await page
      .getByLabel("Party declaration", { exact: true })
      .fill("That's everything for the Night. Advance to Morning.");
    await page.getByRole("button", { name: "Tell the GM" }).click();
    await until(
      async () => f.repo.get(f.id).session.campaign.quarter === "Morning",
    );
    await until(
      async () => readFileSync(models, "utf8").trim().split("\n").length === 4,
    );
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get().n,
      2,
    );
    assert.equal(f.repo.get(f.id).session.journal.length, 2);
    assert.notEqual(
      f.repo.get(f.id).session.campaign.date,
      "13th Springrise, 1165",
    );
    const before = structuredClone(f.repo.get(f.id));
    await Promise.all(Object.values(sheets).map((sh) => sh.page.close()));
    await page.close();
    await stop();
    await start();
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page.getByRole("region", { name: "Shared dice history" }).waitFor();
    await page.getByText(/consolidated GM exchanges saved/).waitFor();
    await page.getByText("Recent campaign rolls", { exact: true }).click();
    assert.equal(
      await page.getByRole("checkbox", { name: /Select saved roll/ }).count(),
      12,
    );
    await page.getByText("Recent campaign rolls", { exact: true }).click();
    assert.deepEqual(f.repo.get(f.id), before);
    assert.equal(
      f.repo
        .get(f.id)
        .session.messages.some((m) => m.sceneImageId === image.id),
      true,
    );
    assert.deepEqual(errors, []);
    await page.screenshot({
      path: path.join(output, "phase7c2-morning-mobile.png"),
      fullPage: false,
    });
    console.log(
      "PASS C.2 Chromium desktop/mobile: no procedure selection; free Endurance/Gear/Push, three activity rolls auto-collected once, eight resource rolls immediately step down and batch once, one Night→Morning receipt, Rules Library auto-auth, existing scene image, restart persistence. Four controlled SDK calls; zero paid OpenAI calls.",
    );
  } catch (e) {
    console.error(logs.slice(-3500));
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

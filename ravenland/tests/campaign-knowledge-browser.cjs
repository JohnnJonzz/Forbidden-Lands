const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { mkdtempSync, rmSync, mkdirSync, readFileSync } = require("node:fs"),
  path = require("node:path"),
  { tmpdir } = require("node:os"),
  net = require("node:net"),
  { randomUUID, createHash } = require("node:crypto"),
  { pathToFileURL } = require("node:url");
const { knowledgeFixture } = require("./campaign-knowledge-fixture.ts"),
  { writeStationarySession } = require("../src/server/gameplay/completion.ts");
(async () => {
  const root = path.resolve(__dirname, ".."),
    folder = mkdtempSync(path.join(tmpdir(), "raven-71b-browser-")),
    f = await knowledgeFixture(folder),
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
      RAVENLAND_KNOWLEDGE_MODEL_LOG: models,
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/phase71b-runtime.mjs"))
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
  }
  try {
    await start();
    browser = await chromium.launch({
      headless: true,
      executablePath: "/usr/bin/chromium",
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const contexts = [];
    for (let i = 0; i < 3; i++)
      contexts.push(
        await browser.newContext({
          extraHTTPHeaders: { Authorization: "Bearer " + tokens[i] },
          viewport: { width: 1440, height: 900 },
        }),
      );
    let pages = [];
    for (const c of contexts) pages.push(await open(c));
    const mechanics = () => {
        const { messages, journal, ...s } = f.repo.get(f.id).session;
        return s;
      },
      before = mechanics();
    await tell(
      pages[0],
      "Introduce the merchant Tovin we meet near Dunscar.",
      "Tovin claims he saw",
    );
    await until(
      () =>
        f.repo.db.prepare("SELECT COUNT(*) n FROM campaign_memories").get()
          .n === 3,
    );
    assert.equal(
      f.repo.get(f.id).session.journal.filter((j) => j.knowledge).length,
      1,
    );
    const gm = pages[2];
    await gm.getByRole("button", { name: "Journal", exact: true }).click();
    await gm
      .getByLabel("Knowledge review reason")
      .fill("Confirm the recorded claim, belief and discovered clue.");
    await gm.getByText("Quiet memory review (3)", { exact: true }).click();
    for (let i = 1; i <= 3; i++) {
      await gm
        .getByRole("button", { name: "Approve memory", exact: true })
        .first()
        .click();
      await until(
        () =>
          f.repo.db
            .prepare(
              "SELECT COUNT(*) n FROM campaign_memories WHERE status='approved'",
            )
            .get().n === i,
      );
      await until(
        async () =>
          (await gm
            .getByRole("button", { name: "Approve memory", exact: true })
            .count()) ===
          3 - i,
      );
    }
    await gm.getByText("Manual memory / secret", { exact: true }).click();
    await gm
      .getByLabel("Memory title", { exact: true })
      .fill("Tovin hidden allegiance");
    await gm
      .getByLabel("Memory summary", { exact: true })
      .fill("HIDDEN-BANDIT: Tovin secretly works for the bandit chief.");
    await gm
      .getByLabel("Information type", { exact: true })
      .selectOption("secret");
    await gm.getByRole("button", { name: "Save memory", exact: true }).click();
    await until(
      () =>
        f.repo.db.prepare("SELECT COUNT(*) n FROM campaign_memories").get()
          .n === 4,
    );
    await gm.getByText("Manual Journal entry", { exact: true }).click();
    await gm
      .getByLabel("Journal title", { exact: true })
      .fill("Private merchant note");
    await gm
      .getByLabel("Journal text", { exact: true })
      .fill("HIDDEN-JOURNAL: The merchant is a secret bandit collaborator.");
    await gm
      .getByLabel("Journal visibility", { exact: true })
      .selectOption("GM Only");
    await gm
      .getByRole("button", { name: "Save Journal entry", exact: true })
      .click();
    await until(() =>
      f.repo
        .get(f.id)
        .session.journal.some((j) => j.title === "Private merchant note"),
    );
    for (const p of pages.slice(0, 2)) {
      const result = await p.evaluate(
        async ({ id, actor }) => {
          const responses = await Promise.all(
            [
              "/api/gameplay/knowledge?" +
                new URLSearchParams({ campaignId: id, actorId: actor }),
              "/api/gameplay/presentation?" +
                new URLSearchParams({ campaignId: id, actorId: actor }),
              "/api/campaigns?id=" + id,
            ].map(async (u) => {
              const r = await fetch(u);
              return { status: r.status, body: await r.text() };
            }),
          );
          return responses;
        },
        { id: f.id, actor: p === pages[0] ? "brom" : "pip" },
      );
      assert.ok(result.every((r) => r.status === 200));
      assert.ok(result.every((r) => !r.body.includes("HIDDEN-")));
    }
    await pages[1]
      .getByRole("button", { name: "Journal", exact: true })
      .click();
    await pages[1]
      .getByRole("heading", { name: "Tovin near Dunscar", exact: true })
      .waitFor();
    assert.equal(
      await pages[1]
        .getByText("Private merchant note", { exact: true })
        .count(),
      0,
    );
    await pages[1]
      .getByRole("button", { name: "Conversation", exact: true })
      .click();
    await tell(
      pages[1],
      "Describe a fox passing the camp.",
      "A fox slips past",
    );
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM campaign_memories").get().n,
      4,
    );
    assert.equal(
      f.repo.get(f.id).session.journal.filter((j) => j.knowledge).length,
      2,
    );
    // Unrelated exchanges are exercised through service calls in integration tests; seed an older long browser transcript while stopped.
    for (const p of pages) await p.goto("about:blank");
    await stop();
    seed();
    await start();
    for (let i = 0; i < pages.length; i++)
      await pages[i].goto(url + "/campaigns/" + f.id + "/play");
    await tell(
      pages[1],
      "What do we remember about the merchant Tovin and the missing caravan?",
      "That remains his claim, not a verified route.",
    );
    const calls = readFileSync(models, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.equal(calls.length, 3);
    assert.ok(
      calls.at(-1).hasClaim &&
        calls.at(-1).hasBelief &&
        !calls.at(-1).secretLeak,
    );
    assert.equal(calls.at(-1).priorStoryInRecent, false);
    assert.deepEqual(mechanics(), before);
    const anon = await browser.newContext();
    const ap = await anon.newPage();
    await ap.goto(url);
    const hidden = await ap.evaluate(async (id) => {
      const r = await fetch("/api/campaigns?id=" + id);
      return { status: r.status, body: await r.text() };
    }, f.id);
    assert.notEqual(hidden.status, 200);
    assert.equal(hidden.body.includes("HIDDEN-"), false);
    await anon.close();
    const layoutResults = [];
    for (const [label, width, height] of [
      ["desktop", 1440, 900],
      ["tablet", 900, 900],
      ["mobile", 390, 844],
    ]) {
      const p = pages[1];
      await p.setViewportSize({ width, height });
      const scroll = p.getByLabel("Scrollable adventure", { exact: true });
      await scroll.waitFor();
      await scroll.evaluate((el) => (el.scrollTop = 0));
      const selectors = [
        ".topbar",
        ".nav-tabs",
        ".phase7-quarter",
        ".session-divider",
      ];
      const boxes = await Promise.all(
        selectors.map((s) => p.locator(s).first().boundingBox()),
      );
      await p.screenshot({ path: path.join(output, label + "-before.png") });
      await scroll.hover();
      await p.mouse.wheel(0, 1500);
      await until(() => scroll.evaluate((el) => el.scrollTop > 20));
      const after = await Promise.all(
        selectors.map((s) => p.locator(s).first().boundingBox()),
      );
      for (let i = 0; i < boxes.length; i++)
        assert.ok(
          Math.abs(boxes[i].y - after[i].y) < 1.1,
          label + " fixed section shifted",
        );
      const input = await p
        .getByLabel("Party declaration", { exact: true })
        .boundingBox();
      assert.ok(
        input.y >= 0 && input.y + input.height <= height,
        label + " composer clipped",
      );
      await p.screenshot({ path: path.join(output, label + "-after.png") });
      await scroll.evaluate((el) => (el.scrollTop = 0));
      await scroll.focus();
      await p.keyboard.press("PageDown");
      await until(() => scroll.evaluate((el) => el.scrollTop > 0));
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      layoutResults.push({
        label,
        fixed: true,
        keyboard: true,
        composer: true,
      });
    }
    const touchContext = await browser.newContext({
      extraHTTPHeaders: { Authorization: "Bearer " + tokens[1] },
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const touchPage = await open(touchContext);
    const touchScroll = touchPage.getByLabel("Scrollable adventure", {
      exact: true,
    });
    await touchScroll.evaluate((el) => (el.scrollTop = 0));
    const tb = await touchScroll.boundingBox(),
      headerBefore = await touchPage.locator(".phase7-quarter").boundingBox(),
      cdp = await touchContext.newCDPSession(touchPage);
    const tx = Math.round(tb.x + tb.width / 2),
      ty = Math.round(tb.y + tb.height * 0.8);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: tx, y: ty }],
    });
    for (let step = 1; step <= 12; step++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: tx, y: ty - step * 15 }],
      });
      await touchPage.waitForTimeout(20);
    }
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await until(() => touchScroll.evaluate((el) => el.scrollTop > 0));
    assert.ok(
      Math.abs(
        (await touchPage.locator(".phase7-quarter").boundingBox()).y -
          headerBefore.y,
      ) < 1.1,
    );
    await touchPage.setViewportSize({ width: 390, height: 400 });
    await touchPage
      .getByLabel("Party declaration", { exact: true })
      .scrollIntoViewIfNeeded();
    const shortInput = await touchPage
      .getByLabel("Party declaration", { exact: true })
      .boundingBox();
    assert.ok(shortInput.y >= 0 && shortInput.y + shortInput.height <= 400);
    await touchContext.close();
    layoutResults.push({
      label: "touch and short viewport",
      touch: true,
      composer: true,
    });
    for (const name of ["Map", "Journal", "Characters", "Conversation"]) {
      await pages[1].getByRole("button", { name, exact: true }).click();
      if (name === "Conversation")
        await pages[1]
          .getByLabel("Scrollable adventure", { exact: true })
          .waitFor();
    }
    assert.equal(readFileSync(models, "utf8").trim().split("\n").length, 3);
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        modelCalls: 3,
        controlledProvider: true,
        liveProvider: false,
        merchantClaim: true,
        roseBelief: true,
        clue: true,
        secretHidden: true,
        restart: true,
        foxPollution: false,
        mechanicsUnchanged: true,
        layouts: layoutResults,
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

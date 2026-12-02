const { recoveryFixture } = require("./library-recovery-fixture.ts"),
  {
    previewRecovery,
    importRecovery,
  } = require("../src/server/library-recovery/recovery.ts"),
  { pdf } = require("./fixtures/sourcebook-pdf.cjs"),
  { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { readFileSync, existsSync, mkdirSync } = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  { randomUUID, createHash } = require("node:crypto"),
  net = require("node:net");
(async () => {
  const f = await recoveryFixture(),
    plan = previewRecovery({ ...f.options, activateHouseRules: true });
  await importRecovery(plan, plan.reviewHash, await f.backup());
  const gmToken = randomUUID() + randomUUID(),
    playerToken = randomUUID() + randomUUID(),
    grants = [
      {
        playerId: "library-gm",
        tokenHash: createHash("sha256").update(gmToken).digest("hex"),
        grants: [
          {
            campaignId: f.id,
            characterIds: f.repo.get(f.id).session.characters.map((c) => c.id),
          },
        ],
      },
      {
        playerId: "library-reader",
        tokenHash: createHash("sha256").update(playerToken).digest("hex"),
        grants: [{ campaignId: f.id, characterIds: ["nerys"] }],
      },
    ];
  f.repo.db
    .prepare("INSERT INTO table_gm_settings VALUES (?,?,?,?,?)")
    .run(f.id, "library-gm", 1, "test-controller", new Date().toISOString());
  const root = path.resolve(__dirname, ".."),
    log = path.join(f.root, "library-models.jsonl"),
    out =
      process.env.RAVENLAND_BROWSER_ARTIFACT_DIR ||
      path.join(f.root, "screens");
  mkdirSync(out, { recursive: true });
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
      RAVENLAND_PLAYER_GRANTS: JSON.stringify(grants),
      OPENAI_API_KEY: "controlled-no-network",
      RAVENLAND_AI_MODE: "openai",
      RAVENLAND_LIBRARY_MODEL_LOG: log,
      NODE_OPTIONS:
        (process.env.NODE_OPTIONS || "") +
        " --import=" +
        pathToFileURL(path.join(root, "tests/fixtures/library-gm-runtime.mjs"))
          .href,
    };
    delete env.RAVENLAND_LOCAL_RUNTIME_KEY;
    delete env.RAVENLAND_GM_REVIEW_TOKEN;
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
    const gm = await browser.newContext({
        extraHTTPHeaders: { Authorization: "Bearer " + gmToken },
        viewport: { width: 1440, height: 1000 },
      }),
      player = await browser.newContext({
        extraHTTPHeaders: { Authorization: "Bearer " + playerToken },
        viewport: { width: 390, height: 844 },
      });
    let page = await gm.newPage(),
      reader = await player.newPage();
    const errors = [];
    for (const p of [page, reader])
      p.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page
      .getByRole("button", { name: "Rules Library", exact: true })
      .click();
    await page.getByLabel("Search Rules Library", { exact: true }).waitFor();
    await page
      .locator('[data-document-id="' + f.rule.id + '"] .rule-result-title')
      .click();
    await page
      .locator(".rules-reader")
      .getByText(/coppermoon players announce/)
      .waitFor();
    await page
      .getByRole("button", { name: "Back to rules results", exact: true })
      .click();
    await page.getByLabel("Search Rules Library", { exact: true }).fill("Cold");
    await page
      .getByRole("button", { name: "Search rules", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: "Forbidden Lands Players Handbook",
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("button", {
        name: "Forbidden Lands Players Handbook",
        exact: true,
      })
      .click();
    await page.locator(".rules-reader pre").waitFor();
    assert.match(await page.locator(".rules-reader").innerText(), /PDF p\./);
    await page
      .getByRole("button", {
        name: "Manage documents and custom rules",
        exact: true,
      })
      .click();
    await page.getByLabel("Sourcebook PDF", { exact: true }).waitFor();
    assert.equal(
      await page
        .getByLabel("Sourcebook administrator token", { exact: true })
        .count(),
      0,
    );
    const bytes = pdf([
      [
        "Disposable synthetic library material.",
        "Citrinepath rules are available for the restoration acceptance test.",
      ],
    ]);
    await page.getByLabel("Sourcebook PDF", { exact: true }).setInputFiles({
      name: "disposable-acceptance.pdf",
      mimeType: "application/pdf",
      buffer: bytes,
    });
    await page
      .getByLabel("New sourcebook title", { exact: true })
      .fill("Disposable recovery acceptance");
    await page
      .getByLabel("New sourcebook visibility", { exact: true })
      .selectOption("Public Rules");
    await page
      .getByRole("button", { name: "Upload and Index", exact: true })
      .click();
    await until(
      () =>
        !!f.repo.db
          .prepare(
            "SELECT 1 FROM source_documents WHERE title='Disposable recovery acceptance' AND status='Indexed'",
          )
          .get(),
    );
    // Existing text importer must receive campaignId and use the assigned Table GM, without an unlock token.
    await page.getByLabel("Import rules file", { exact: true }).setInputFiles({
      name: "disposable-custom.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(
        "# A synthetic rule\n\nCitrinepath marks this optional test reference.\n",
      ),
    });
    await page
      .getByRole("status")
      .filter({ hasText: "Imported into editor only." })
      .waitFor();
    await page.getByRole("button", { name: "Save Rule", exact: true }).click();
    await page
      .getByRole("status")
      .filter({ hasText: "Rule saved and indexed." })
      .waitFor();
    await page
      .getByRole("button", { name: "Conversation", exact: true })
      .click();
    const before = structuredClone(f.repo.get(f.id).session);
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
    await tell(
      "What does the original Forbidden Lands Player's Handbook say about recovering from Cold?",
      "physical PDF p.",
    );
    await tell(
      "How does pushing a roll work under our coppermoon house rule?",
      "approved campaign house rule",
    );
    const calls = readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(calls.length, 2);
    assert.ok(calls[0].hasColdEvidence);
    assert.ok(calls[0].references.every((r) => r.sourceType === "pdf"));
    assert.equal(calls[1].references[0].overrideApplicable, true);
    assert.ok(calls.every((r) => !r.privateMaterial && r.contextBytes < 98304));
    await reader.goto(url + "/campaigns/" + f.id + "/play");
    await reader
      .getByRole("button", { name: "Rules Library", exact: true })
      .click();
    await reader.getByLabel("Search Rules Library", { exact: true }).waitFor();
    assert.equal(
      await reader
        .getByRole("button", {
          name: "Manage documents and custom rules",
          exact: true,
        })
        .count(),
      0,
    );
    assert.equal(
      await reader.getByText("SecretGMTestRule", { exact: true }).count(),
      0,
    );
    assert.equal(
      (
        await player.request.get(url + "/api/compendium?campaignId=" + f.id)
      ).status(),
      403,
    );
    assert.equal(
      (
        await player.request.get(
          url + "/api/rules?campaignId=" + f.id + "&id=" + f.hidden.id,
        )
      ).status(),
      404,
    );
    assert.ok(
      [401, 403].includes(
        (await fetch(url + "/api/rules?campaignId=" + f.id)).status,
      ),
    );
    const doc = f.repo.db
      .prepare(
        "SELECT id,revision FROM source_documents WHERE title='Disposable recovery acceptance'",
      )
      .get();
    assert.equal(
      (
        await player.request.post(url + "/api/sourcebooks", {
          data: {
            type: "classify",
            campaignId: f.id,
            documentId: doc.id,
            revision: doc.revision,
            metadata: {
              title: "Unauthorized",
              category: "Rules",
              visibility: "GM Only",
            },
          },
        })
      ).status(),
      403,
    );
    await page.close();
    await reader.close();
    await stop();
    await start();
    page = await gm.newPage();
    reader = await player.newPage();
    await reader.goto(url + "/campaigns/" + f.id + "/play");
    await reader
      .getByRole("button", { name: "Rules Library", exact: true })
      .click();
    await reader
      .getByLabel("Search Rules Library", { exact: true })
      .fill("Citrinepath");
    await reader
      .getByRole("button", { name: "Search rules", exact: true })
      .click();
    await reader
      .getByRole("button", {
        name: "Disposable recovery acceptance",
        exact: true,
      })
      .waitFor();
    await reader.screenshot({
      path: path.join(out, "controlled-library-mobile.png"),
    });
    assert.equal(
      await reader.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page.goto(url + "/campaigns/" + f.id + "/play");
    await page
      .getByRole("button", { name: "Rules Library", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: "Forbidden Lands Players Handbook",
        exact: true,
      })
      .waitFor();
    await page.screenshot({
      path: path.join(out, "controlled-library-desktop.png"),
    });
    const after = f.repo.get(f.id).session;
    for (const key of Object.keys(before).filter(
      (k) => !["messages", "journal"].includes(k),
    ))
      assert.deepEqual(after[key], before[key]);
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_activities").get().n,
      0,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        controlledProvider: true,
        liveProvider: false,
        legacyImport: true,
        pdfPages: true,
        customRule: true,
        noUnlockPrompt: true,
        assignedGMUpload: true,
        newPDFIndexed: true,
        textImport: true,
        privacy: true,
        restart: true,
        providerCalls: 2,
        sandboxMechanicsUnchanged: true,
      }),
    );
  } catch (e) {
    console.error(logs.slice(-7000));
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

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { realpathSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { knowledgeFixture } from "./campaign-knowledge-fixture";
import { adoptDailyChronicle } from "../scripts/phase7-daily-chronicle";
import {
  chronicleView,
  chronicleSources,
  executeChronicle,
} from "../src/server/gameplay/chronicle";
import { writeStationarySession } from "../src/server/gameplay/completion";
import {
  knowledgeContext,
  knowledgeView,
  executeKnowledge,
} from "../src/server/gameplay/knowledge";
import { SqliteCampaignRepository } from "../src/server/sqlite";
import { chronicleFixture, narrative } from "./daily-chronicle-fixture";
function command(f: any, operation: string, extra: object = {}) {
  const v = chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file);
  return {
    campaignId: f.id,
    actorId: f.actor,
    runId: f.command().runId,
    operationId: randomUUID(),
    date: f.date,
    revision: v.state.revision,
    operation,
    ...extra,
  };
}
function mechanics(f: any) {
  const { messages, journal, ...rest } = f.repo.get(f.id)!.session;
  return rest;
}
test("the actual npm Daily Chronicle entrypoint installs migration 008 on an adopted B profile without changing campaign data", async () => {
  const f = await knowledgeFixture();
  let reader = f.repo;
  try {
    const before = reader.get(f.id);
    const existingTables = reader.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name<>'phase7_schema_migrations' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%' ORDER BY name",
      )
      .all()
      .map((row) => String(row.name));
    // Snapshot ordinary tables and FTS backing tables, not computed virtual views.
    // Hash stored rows so assertion failures cannot print private sourcebook bodies.
    const storedData = () =>
      Object.fromEntries(
        existingTables.map((name) => [
          name,
          createHash("sha256")
            .update(
              JSON.stringify(
                reader.db
                  .prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"')
                  .all(),
              ),
            )
            .digest("hex"),
        ]),
      );
    const beforeData = storedData();
    const beforeMigrations = reader.db
      .prepare("SELECT * FROM phase7_schema_migrations ORDER BY version")
      .all();

    assert.ok(
      reader.db
        .prepare(
          "SELECT 1 FROM phase7_schema_migrations WHERE version='007_campaign_knowledge'",
        )
        .get(),
    );
    assert.equal(
      reader.db
        .prepare("SELECT 1 FROM sqlite_master WHERE name='phase7_chronicles'")
        .get(),
      undefined,
    );
    const npmEntrypoint = process.env.npm_execpath;
    assert.ok(
      npmEntrypoint,
      "Run this CLI regression using npm run test:daily-chronicle or npm run test:phase7.",
    );
    // Execute npm itself through Node, avoiding platform-specific npm.cmd shell quoting.
    const npmCli = join(dirname(realpathSync(npmEntrypoint)), "npm-cli.js");
    const run = () => {
      // Model the documented stopped-profile workflow, then reopen after the CLI migration.
      reader.close();
      const result = spawnSync(
        process.execPath,
        [
          npmCli,
          "run",
          "--silent",
          "phase7:daily-chronicle",
          "--",
          "--directory",
          f.p.root,
          "--backup",
          join(f.root, "backup"),
        ],
        {
          cwd: process.cwd(),
          encoding: "utf8",
          timeout: 30000,
        },
      );
      assert.equal(result.error, undefined);
      assert.equal(result.status, 0, result.stderr || result.stdout);
      reader = new SqliteCampaignRepository(f.p.database, { readOnly: true });
      assert.deepEqual(JSON.parse(result.stdout.trim()), {
        milestone: "7.1B.1",
        campaignId: f.id,
        sessionReplaced: false,
        clockAdvanced: false,
        historicalRollsReplayed: false,
      });
    };
    run();
    assert.ok(
      reader.db
        .prepare(
          "SELECT 1 FROM phase7_schema_migrations WHERE version='008_daily_chronicle'",
        )
        .get(),
    );
    for (const table of ["phase7_chronicles", "phase7_chronicle_generations"]) {
      assert.ok(
        reader.db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
          .get(table),
      );
      assert.equal(
        reader.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get()!.n,
        0,
      );
    }
    assert.deepEqual(reader.get(f.id), before);
    assert.deepEqual(storedData(), beforeData);
    assert.deepEqual(
      reader.db
        .prepare(
          "SELECT * FROM phase7_schema_migrations WHERE version<>'008_daily_chronicle' ORDER BY version",
        )
        .all(),
      beforeMigrations,
    );
    run();
    assert.equal(
      reader.db
        .prepare(
          "SELECT COUNT(*) n FROM phase7_schema_migrations WHERE version='008_daily_chronicle'",
        )
        .get()!.n,
      1,
    );
    assert.deepEqual(reader.get(f.id), before);
    assert.deepEqual(storedData(), beforeData);
    assert.deepEqual(
      reader.db
        .prepare(
          "SELECT * FROM phase7_schema_migrations WHERE version<>'008_daily_chronicle' ORDER BY version",
        )
        .all(),
      beforeMigrations,
    );
  } finally {
    if (reader.db.isOpen) reader.close();
    rmSync(f.root, { recursive: true, force: true });
  }
});
test("explicit Chronicle adoption preserves Session, requires a backup, and is idempotent", async () => {
  const f = await knowledgeFixture();
  try {
    const before = f.repo.get(f.id);
    assert.throws(() => adoptDailyChronicle(f.p.root, join(f.root, "absent")));
    adoptDailyChronicle(f.p.root, join(f.root, "backup"));
    adoptDailyChronicle(f.p.root, join(f.root, "backup"));
    assert.deepEqual(f.repo.get(f.id), before);
  } finally {
    f.close();
  }
});
test("one bounded day request creates a draft only; save is idempotent and recall survives SQLite reopening without changing mechanics", async () => {
  const f = await chronicleFixture();
  try {
    const before = mechanics(f);
    let calls = 0;
    const generate = command(f, "generate");
    const provider = async (ctx: any) => {
      calls++;
      assert.equal(ctx.purpose, "daily_chronicle");
      assert.equal(ctx.partialDay, true);
      assert.ok(
        ctx.movement.some(
          (m: any) => m.from.hex === "V08" && m.to.hex === "V09",
        ),
      );
      assert.deepEqual(new Set(ctx.quarters), new Set(["Evening", "Night"]));
      assert.doesNotMatch(
        JSON.stringify(ctx),
        /OTHER_DAY_MARKER|Pending dice:/,
      );
      return { text: narrative };
    };
    await executeChronicle(f.repo, generate, f.principal, f.file, provider);
    await executeChronicle(f.repo, generate, f.principal, f.file, provider);
    assert.equal(calls, 1);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      0,
    );
    const save = command(f, "save");
    await executeChronicle(f.repo, save, f.principal, f.file);
    await executeChronicle(f.repo, save, f.principal, f.file);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      1,
    );
    assert.deepEqual(mechanics(f), before);
    const reopen = new SqliteCampaignRepository(f.p.database);
    try {
      assert.match(
        JSON.stringify(
          knowledgeContext(
            reopen,
            f.id,
            "our night Dark Forest Elyanna fox walking stick",
          ),
        ),
        /leaf motifs/,
      );
      assert.equal(
        chronicleView(reopen, f.id, f.actor, f.principal, f.date, f.file).saved!
          .text,
        narrative,
      );
    } finally {
      reopen.close();
    }
    assert.equal(
      f.repo.db.prepare("SELECT count(*) n FROM campaign_memories").get()!.n,
      0,
    );
  } finally {
    f.close();
  }
});
test("regeneration preserves the old draft until explicit replacement; editing and corrected saves retain one audited Journal account", async () => {
  const f = await chronicleFixture();
  try {
    await executeChronicle(
      f.repo,
      command(f, "generate"),
      f.principal,
      f.file,
      async () => ({ text: narrative }),
    );
    await executeChronicle(f.repo, command(f, "save"), f.principal, f.file);
    await executeChronicle(
      f.repo,
      command(f, "generate"),
      f.principal,
      f.file,
      async () => ({
        text: "A peaceful evening beneath the trees. Elyanna carved leaf motifs.",
      }),
    );
    let v = chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file);
    assert.equal(v.state.draft!.text, narrative);
    assert.match(v.state.candidate!.text, /peaceful/);
    await executeChronicle(
      f.repo,
      command(f, "accept-replacement"),
      f.principal,
      f.file,
    );
    await executeChronicle(
      f.repo,
      command(f, "edit", {
        title: "Leaves and Foxes",
        text: "Elyanna carved leaf motifs after meeting a fox. No inventory change was recorded.",
      }),
      f.principal,
      f.file,
    );
    await executeChronicle(f.repo, command(f, "save"), f.principal, f.file);
    v = chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file);
    assert.equal(v.saved!.title, "Leaves and Foxes");
    assert.equal(v.saved!.knowledge!.revision, 2);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      1,
    );
    assert.ok(
      (f.repo.db
        .prepare(
          "SELECT count(*) n FROM phase7_knowledge_audit WHERE kind LIKE 'chronicle-%'",
        )
        .get()!.n as number) > 0,
    );
  } finally {
    f.close();
  }
});
test("provider failure preserves prior draft and mechanics; missing credentials are explicit and retry does not call again", async () => {
  const f = await chronicleFixture();
  try {
    await executeChronicle(
      f.repo,
      command(f, "generate"),
      f.principal,
      f.file,
      async () => ({ text: narrative }),
    );
    const before = mechanics(f),
      c = command(f, "generate");
    let calls = 0;
    const reject = async () => {
      calls++;
      throw Error("Controlled provider unavailable");
    };
    const result = await executeChronicle(
      f.repo,
      c,
      f.principal,
      f.file,
      reject,
    );
    assert.equal(result.status, "provider_error");
    await executeChronicle(f.repo, c, f.principal, f.file, reject);
    assert.equal(calls, 1);
    assert.equal(
      chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file).state
        .draft!.text,
      narrative,
    );
    assert.deepEqual(mechanics(f), before);
  } finally {
    f.close();
  }
});
test("simultaneous generation uses one lease; stale and simultaneous saves cannot create conflicting accounts", async () => {
  const f = await chronicleFixture();
  try {
    let release!: (x: any) => void;
    const pending = executeChronicle(
      f.repo,
      command(f, "generate"),
      f.principal,
      f.file,
      () => new Promise((r) => (release = r)),
    );
    await assert.rejects(
      executeChronicle(
        f.repo,
        command(f, "generate"),
        f.principal,
        f.file,
        async () => ({ text: "Should never run" }),
      ),
      /in progress/,
    );
    release({ text: narrative });
    await pending;
    const first = command(f, "save"),
      second = { ...first, operationId: randomUUID() };
    const outcomes = await Promise.allSettled([
      executeChronicle(f.repo, first, f.principal, f.file),
      executeChronicle(f.repo, second, f.principal, f.file),
    ]);
    assert.equal(outcomes.filter((v) => v.status === "fulfilled").length, 1);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      1,
    );
  } finally {
    f.close();
  }
});
test("non-GM cannot generate/edit/save/read drafts; private records do not enter public Chronicle sources", async () => {
  const f = await chronicleFixture();
  try {
    const player = { ...f.principal, playerId: "different-player" };
    assert.throws(
      () => chronicleView(f.repo, f.id, f.actor, player, f.date, f.file),
      /Table GM/,
    );
    for (const operation of ["generate", "edit", "save"])
      await assert.rejects(
        executeChronicle(
          f.repo,
          command(f, operation, {
            ...(operation === "edit"
              ? { title: "Forbidden", text: "Forbidden" }
              : {}),
          }),
          player,
          f.file,
        ),
        /Table GM/,
      );
    const s = structuredClone(f.repo.get(f.id)!.session);
    s.journal.push({
      id: randomUUID(),
      title: "PRIVATE_MARKER",
      text: "PRIVATE_MARKER",
      knowledge: {
        visibility: "GM Only",
        review: "confirmed",
        date: f.date,
        quarter: "Night",
        hex: "V09",
        location: "Dark Forest",
        characterIds: [],
        npcIds: [],
        decisions: [],
        discoveries: [],
        objectives: [],
        sourceMessageIds: [],
        memoryIds: [],
        runId: f.command().runId,
        turnId: randomUUID(),
        revision: 1,
        createdAt: new Date().toISOString(),
        origin: "Table GM",
      },
    });
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    assert.doesNotMatch(
      JSON.stringify(chronicleSources(f.repo, f.id, f.date)),
      /PRIVATE_MARKER/,
    );
  } finally {
    f.close();
  }
});

test("skip, unsaved draft, saved draft and provider failure never gate the existing ready Night-to-Morning receipt", async () => {
  const { readyNight } = await import("./daily-chronicle-fixture");
  for (const mode of ["skip", "draft", "saved", "failed"]) {
    const f = await chronicleFixture();
    try {
      await readyNight(f);
      const beforeDate = f.repo.get(f.id)!.session.campaign.date;
      if (mode !== "skip")
        await executeChronicle(
          f.repo,
          command(f, "generate"),
          f.principal,
          f.file,
          async () => {
            if (mode === "failed") throw Error("Provider unavailable");
            return { text: narrative };
          },
        );
      if (mode === "saved")
        await executeChronicle(f.repo, command(f, "save"), f.principal, f.file);
      assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
      const complete = f.command({ operation: "complete" });
      f.quarter({ ...complete });
      const after = f.repo.get(f.id)!;
      assert.equal(after.session.campaign.quarter, "Morning");
      assert.notEqual(after.session.campaign.date, beforeDate);
      f.quarter({ ...complete });
      assert.deepEqual(f.repo.get(f.id), after);
    } finally {
      f.close();
    }
  }
});

test("generation can outlive a legitimate day advance without holding the completion lane or changing the new day", async () => {
  const { readyNight } = await import("./daily-chronicle-fixture");
  const f = await chronicleFixture();
  try {
    await readyNight(f);
    let release!: (value: any) => void;
    const pending = executeChronicle(
      f.repo,
      command(f, "generate"),
      f.principal,
      f.file,
      () => new Promise((r) => (release = r)),
    );
    f.quarter({ operation: "complete" });
    const before = mechanics(f);
    release({ text: narrative });
    await pending;
    assert.deepEqual(mechanics(f), before);
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Morning");
    assert.match(
      chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file).state
        .draft!.text,
      /leaf motifs/,
    );
  } finally {
    f.close();
  }
});

test("expired generation is recoverable without replay, and previous-day selection uses only that day", async () => {
  const f = await chronicleFixture();
  try {
    let release!: (x: any) => void;
    const c = command(f, "generate"),
      pending = executeChronicle(
        f.repo,
        c,
        f.principal,
        f.file,
        () => new Promise((r) => (release = r)),
      );
    f.repo.db
      .prepare(
        "UPDATE phase7_chronicle_generations SET lease_until=0 WHERE operation_id=?",
      )
      .run(c.operationId);
    assert.match(
      chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file)
        .generationError!,
      /interrupted/,
    );
    release({ text: narrative });
    await assert.rejects(pending, /interrupted/);
    assert.equal(
      chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file).state
        .draft,
      null,
    );
    await executeChronicle(
      f.repo,
      command(f, "generate"),
      f.principal,
      f.file,
      async () => ({ text: narrative }),
    );
    let called = 0;
    await executeChronicle(
      f.repo,
      { ...command(f, "generate"), date: "12th Springrise, 1165", revision: 1 },
      f.principal,
      f.file,
      async (ctx: any) => {
        called++;
        assert.match(JSON.stringify(ctx.messages), /OTHER_DAY_MARKER/);
        assert.doesNotMatch(JSON.stringify(ctx.messages), /leaf motifs/);
        return { text: "The recorded morning involved an icy mountain." };
      },
    );
    assert.equal(called, 1);
  } finally {
    f.close();
  }
});

test("missing configuration makes no provider request and saves no invented account", async () => {
  const f = await chronicleFixture();
  const key = process.env.OPENAI_API_KEY,
    mode = process.env.RAVENLAND_AI_MODE;
  try {
    delete process.env.OPENAI_API_KEY;
    process.env.RAVENLAND_AI_MODE = "openai";
    const result = await executeChronicle(
      f.repo,
      command(f, "generate"),
      f.principal,
      f.file,
    );
    assert.equal(result.status, "provider_error");
    assert.equal(result.diagnostics.attempted, false);
    assert.equal(result.diagnostics.fallbackReason, "missing_api_key");
    assert.equal(
      chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file).state
        .draft,
      null,
    );
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      0,
    );
  } finally {
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
    if (mode === undefined) delete process.env.RAVENLAND_AI_MODE;
    else process.env.RAVENLAND_AI_MODE = mode;
    f.close();
  }
});

test("saved Chronicle revisions use Journal-compatible audit snapshots and restore through the existing GM editor", async () => {
  const f = await chronicleFixture();
  try {
    await executeChronicle(
      f.repo,
      command(f, "generate"),
      f.principal,
      f.file,
      async () => ({ text: narrative }),
    );
    await executeChronicle(f.repo, command(f, "save"), f.principal, f.file);
    await executeChronicle(
      f.repo,
      command(f, "edit", {
        title: "Corrected Chronicle",
        text: "Elyanna carved leaves. The fox remained an ordinary fox.",
      }),
      f.principal,
      f.file,
    );
    await executeChronicle(f.repo, command(f, "save"), f.principal, f.file);
    const v = chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file),
      audit = f.repo.db
        .prepare(
          "SELECT * FROM phase7_knowledge_audit WHERE entry_id=? AND kind='journal-chronicle-save' AND before_json IS NOT NULL",
        )
        .get(v.saved!.id)!;
    assert.equal(JSON.parse(String(audit.before_json)).text, narrative);
    executeKnowledge(
      f.repo,
      {
        campaignId: f.id,
        actorId: f.actor,
        runId: f.command().runId,
        operationId: randomUUID(),
        operation: "journal-restore",
        id: v.saved!.id,
        revision: v.saved!.knowledge!.revision,
        auditId: String(audit.id),
        reason: "Restore the original reviewed daily account.",
      },
      f.principal,
      f.file,
    );
    assert.equal(
      chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file).saved!
        .text,
      narrative,
    );
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      1,
    );
  } finally {
    f.close();
  }
});

test("interrupted migration leaves no partial draft tables and retry uses the same verified stopped backup", async () => {
  const f = await knowledgeFixture();
  try {
    const before = f.repo.get(f.id);
    f.repo.db.exec(
      "CREATE TRIGGER fail_chronicle_migration BEFORE INSERT ON phase7_schema_migrations WHEN NEW.version='008_daily_chronicle' BEGIN SELECT RAISE(ABORT,'controlled migration interruption'); END;",
    );
    assert.throws(
      () => adoptDailyChronicle(f.p.root, join(f.root, "backup")),
      /interruption/,
    );
    assert.equal(
      f.repo.db
        .prepare(
          "SELECT count(*) n FROM sqlite_master WHERE name IN ('phase7_chronicles','phase7_chronicle_generations')",
        )
        .get()!.n,
      0,
    );
    assert.deepEqual(f.repo.get(f.id), before);
    f.repo.db.exec("DROP TRIGGER fail_chronicle_migration");
    adoptDailyChronicle(f.p.root, join(f.root, "backup"));
    assert.deepEqual(f.repo.get(f.id), before);
  } finally {
    f.close();
  }
});

test("calendar aliases share a single Chronicle identity before either spelling has a saved row", async () => {
  const f = await chronicleFixture();
  try {
    const s = structuredClone(f.repo.get(f.id)!.session);
    s.environment ??= {
      calendar: null,
      hexFlower: null,
      protocolRevision: 0,
      weather: [],
      currentWeatherId: null,
      weatherStatus: "pending",
      review: "",
      audit: [],
    };
    s.environment.calendar = {
      phases: [
        "Springrise",
        "Springwane",
        "Summerrise",
        "Summerwane",
        "Fallrise",
        "Fallwane",
        "Winterrise",
        "Winterwane",
      ].map((name) => ({ name, days: 45 })),
      source: "Table GM fixture",
      reason: "Explicit test calendar label correction only.",
      labelAliases: [{ from: "Stillfall", to: "Springrise", year: 1165 }],
    };
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    const c = command(f, "edit", {
      title: "One account",
      text: "The recorded fox remained an ordinary fox.",
    });
    await executeChronicle(
      f.repo,
      { ...c, date: "13th Stillfall, 1165" },
      f.principal,
      f.file,
    );
    await assert.rejects(
      executeChronicle(
        f.repo,
        { ...c, operationId: randomUUID() },
        f.principal,
        f.file,
      ),
      /changed/,
    );
    await executeChronicle(f.repo, command(f, "save"), f.principal, f.file);
    const old = chronicleView(
        f.repo,
        f.id,
        f.actor,
        f.principal,
        "13th Stillfall, 1165",
        f.file,
      ),
      current = chronicleView(
        f.repo,
        f.id,
        f.actor,
        f.principal,
        f.date,
        f.file,
      );
    assert.equal(old.saved!.id, current.saved!.id);
    assert.equal(
      f.repo.db.prepare("SELECT count(*) n FROM phase7_chronicles").get()!.n,
      1,
    );
  } finally {
    f.close();
  }
});

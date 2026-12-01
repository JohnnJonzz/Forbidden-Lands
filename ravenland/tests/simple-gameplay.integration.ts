import { execFileSync } from "node:child_process";
import { chronicleSources } from "../src/server/gameplay/chronicle";
import { ImageLibrary } from "../src/server/images/library";
import sharp from "sharp";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { knowledgeFixture } from "./campaign-knowledge-fixture";
import { createCleanCampaign } from "../scripts/phase7-clean";
import { SqliteCampaignRepository } from "../src/server/sqlite";
import { readProfile, profileFile } from "../src/server/gameplay/profile";
import { gameplayView, executeGameplay } from "../src/server/gameplay/service";
import { simpleAction } from "../src/server/gameplay/simple-actions";
import { converse } from "../src/server/gameplay/conversation";
import {
  executeQuarter,
  writeStationarySession,
} from "../src/server/gameplay/completion";
import { executeRoll } from "../src/server/gameplay/roll-engine";
import {
  submitBatch,
  autoCollectShared,
} from "../src/server/gameplay/shared-play";
import { simpleMode } from "../src/server/gameplay/simple-mode";
import { testRun, resetTest } from "../src/server/gameplay/test-runs";
import { SourcebookLibrary } from "../src/server/sourcebooks/library";
export async function simpleFixture() {
  const root = mkdtempSync(join(tmpdir(), "raven-simple-"));
  mkdirSync(join(root, "source"));
  const old = await knowledgeFixture(join(root, "source"));
  const bytes = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "#334433" },
  })
    .png()
    .toBuffer();
  await new ImageLibrary(old.repo, old.p.images).upload(
    old.id,
    { bytes, type: "image/png", name: "A forest trail" },
    "Scene",
  );
  old.plan();
  const before = structuredClone(old.repo.get(old.id));
  const report = await createCleanCampaign(
    old.p.root,
    join(root, "clean"),
    join(root, "backup"),
  );
  assert.deepEqual(old.repo.get(old.id), before);
  const p = readProfile(report.profile),
    repo = new SqliteCampaignRepository(p.database),
    id = p.campaignId,
    file = profileFile(p.root),
    principal = {
      mode: "trusted-local" as const,
      playerId: "trusted-local",
      grants: [
        {
          campaignId: id,
          characterIds: repo.get(id)!.session.characters.map((c) => c.id),
        },
      ],
    };
  // Fixture source assigns another controller; this disposable profile uses the actual local controller for acceptance.
  repo.db.prepare("DELETE FROM table_gm_settings WHERE campaign_id=?").run(id);
  return {
    root,
    old,
    report,
    p,
    repo,
    id,
    file,
    principal,
    actor: repo.get(id)!.session.characters[0].id,
    close() {
      repo.close();
      old.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
const fixtureOnly = process.env.RAVENLAND_SIMPLE_FIXTURE_ONLY === "1";
if (!fixtureOnly) {
  test("clean creation keeps the old profile intact, copies scoped indexed books and map, clears inherited state and uses explicit synthetic starters", async () => {
    const f = await simpleFixture();
    try {
      const s = f.repo.get(f.id)!.session;
      assert.equal(simpleMode(f.repo, f.id), true);
      assert.equal(s.campaign.date, "1st Springrise, 1165");
      assert.equal(s.campaign.quarter, "Morning");
      assert.equal(s.campaign.hex, "V09");
      assert.equal(s.messages.length, 0);
      assert.equal(s.journal.length, 0);
      assert.equal(s.dice?.length, 0);
      assert.equal(
        f.repo.db.prepare("SELECT COUNT(*) n FROM campaign_memories").get()!.n,
        0,
      );
      assert.equal(
        f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_roll_requests").get()!
          .n,
        0,
      );
      assert.equal(
        f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_activities").get()!.n,
        0,
      );
      assert.deepEqual(
        s.characters.map((c) => c.name),
        ["Grogahx", "Edrus", "Elyanna", "Rose Underbough"],
      );
      for (const c of s.characters) {
        assert.equal(c.sheet!["res-food"], "D8");
        assert.equal(
          c.sheet!["attr-strength"],
          c.sheet!["attr-strength-regular"],
        );
        assert.deepEqual(c.sheet!.gear, []);
        assert.deepEqual(c.sheet!.injuries, []);
      }
      assert.equal(
        new SourcebookLibrary(f.repo).search(
          { campaignId: f.id, query: "Resource Die" },
          "admin",
          4,
        ).length > 0,
        true,
      );
      assert.ok(
        f.repo.db
          .prepare("SELECT 1 FROM geography_hexes WHERE coordinate='V09'")
          .get(),
      );
      await assert.rejects(
        () =>
          createCleanCampaign(
            f.old.p.root,
            f.p.root,
            join(f.root, "another-backup"),
          ),
        /never overwritten/,
      );
    } finally {
      f.close();
    }
  });
  test("ordinary actions and completion language all reach the controlled storyteller with real state, saved dice, map and sources, without a planner", async () => {
    const f = await simpleFixture();
    try {
      const inputs = [
        "We travel north.",
        "Grogahx makes camp.",
        "Everyone sleeps.",
        "Food rolls have been made, please complete the Night Quarter Day.",
      ];
      const before = f.repo.get(f.id)!.session.campaign;
      for (const text of inputs) {
        const v = gameplayView(f.repo, f.id, f.actor, f.principal, f.file);
        let context: any;
        const r = await converse(
          f.repo,
          {
            type: "declare",
            campaignId: f.id,
            actorId: f.actor,
            runId: v.run!.id,
            operationId: randomUUID(),
            campaignRevision: v.campaignRevision,
            activityRevision: null,
            text,
          },
          f.principal,
          f.file,
          async (c) => {
            context = c;
            return {
              text: "The forest trail curves between the old pines.",
              imageId: context.availableImages[0].id,
            };
          },
        );
        assert.equal(r.text, "The forest trail curves between the old pines.");
        assert.equal(context.input, text);
        assert.equal(context.simpleMode, true);
        assert.equal(context.mapContext.current.coordinate, "V09");
        assert.equal(context.clock.quarter, "Morning");
      }
      assert.deepEqual(f.repo.get(f.id)!.session.campaign, before);
      assert.equal(
        f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_activities").get()!.n,
        0,
      );
      assert.equal(
        gameplayView(f.repo, f.id, f.actor, f.principal, f.file).blockers
          .length,
        0,
      );
    } finally {
      f.close();
    }
  });
  test("GM condition, clock and map controls are audited, once-only, revision-checked and deny ordinary players without healing attribute damage", async () => {
    const f = await simpleFixture();
    try {
      const run = testRun(f.repo, f.id)!.id;
      const command = (operation: string, extra = {}) => ({
        campaignId: f.id,
        actorId: f.actor,
        runId: run,
        operationId: randomUUID(),
        revision: f.repo.get(f.id)!.revision,
        reason: "Controlled test ruling",
        operation,
        ...extra,
      });
      const player = {
        playerId: "ordinary",
        grants: [{ campaignId: f.id, characterIds: [f.actor] }],
      };
      assert.throws(
        () => simpleAction(f.repo, command("advance"), player, f.file),
        /Table GM/,
      );
      let c = command("condition", {
        characterId: f.actor,
        condition: "cold",
        value: true,
      });
      simpleAction(f.repo, c, f.principal, f.file);
      const s = f.repo.get(f.id)!.session;
      s.characters[0].sheet!["attr-strength"] = "1";
      f.repo.db.exec("BEGIN");
      writeStationarySession(f.repo, f.id, s);
      f.repo.db.exec("COMMIT");
      simpleAction(
        f.repo,
        command("condition", {
          characterId: f.actor,
          condition: "cold",
          value: false,
        }),
        f.principal,
        f.file,
      );
      assert.equal(
        f.repo.get(f.id)!.session.characters[0].sheet!["attr-strength"],
        "1",
      );
      c = command("advance");
      simpleAction(f.repo, c, f.principal, f.file);
      assert.equal(simpleAction(f.repo, c, f.principal, f.file).replayed, true);
      assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Day");
      assert.equal(f.repo.get(f.id)!.session.calendarState!.elapsedQuarters, 1);
      assert.throws(
        () =>
          simpleAction(
            f.repo,
            { ...c, operationId: randomUUID() },
            f.principal,
            f.file,
          ),
        /changed/,
      );
      simpleAction(
        f.repo,
        command("move", { hex: "V09" }),
        f.principal,
        f.file,
      );
      assert.equal(f.repo.get(f.id)!.session.campaign.hex, "V09");
      assert.throws(
        () =>
          simpleAction(
            f.repo,
            command("move", { hex: "ZZ99" }),
            f.principal,
            f.file,
          ),
        /authoritative/,
      );
      assert.equal(
        f.repo.db.prepare("SELECT COUNT(*) n FROM phase72_audit").get()!.n,
        4,
      );
    } finally {
      f.close();
    }
  });
  test("normal unlinked sheet dice, legal Push and resources work once while disabled procedural endpoints cannot act", async () => {
    const f = await simpleFixture();
    try {
      const run = testRun(f.repo, f.id)!.id;
      const base = () => ({
        campaignId: f.id,
        actorId: f.actor,
        runId: run,
        operationId: randomUUID(),
        activityId: run,
        revision: null,
      });
      const roll = {
        ...base(),
        operation: "roll",
        requestId: null,
        expression: {
          kind: "pool",
          skill: "Scouting",
          attribute: "wits",
          base: 3,
          skillDice: 1,
          gear: 0,
          artifacts: [],
        },
      };
      const saved = executeRoll(f.repo, roll, f.principal, f.file, () => 3);
      executeRoll(
        f.repo,
        { ...base(), operation: "push", requestId: null, rollId: saved.rollId },
        f.principal,
        f.file,
        () => 6,
      );
      assert.equal(
        f.repo.get(f.id)!.session.dice!.find((d) => d.id === saved.rollId)!
          .result.pushed,
        true,
      );
      assert.equal(
        executeRoll(f.repo, roll, f.principal, f.file, () => 1).replayed,
        true,
      );
      const food = {
        ...base(),
        operation: "roll",
        requestId: null,
        resource: "food",
        expression: { kind: "dice", expression: "D8" },
      };
      executeRoll(f.repo, food, f.principal, f.file, () => 2);
      executeRoll(f.repo, food, f.principal, f.file, () => 2);
      assert.equal(
        f.repo.get(f.id)!.session.characters[0].sheet!["res-food"],
        "D6",
      );
      await autoCollectShared(f.repo, f.id, f.principal);
      assert.equal(
        f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_shared_batches").get()!
          .n,
        0,
      );
      const snapshot = structuredClone(f.repo.get(f.id));
      assert.throws(
        () =>
          executeGameplay(
            f.repo,
            {
              type: "declare",
              campaignId: f.id,
              actorId: f.actor,
              runId: run,
              operationId: randomUUID(),
              campaignRevision: snapshot!.revision,
              activityRevision: null,
              text: "We rest.",
            },
            f.principal,
            f.file,
          ),
        /disabled/,
      );
      assert.throws(
        () =>
          executeQuarter(
            f.repo,
            {
              campaignId: f.id,
              actorId: f.actor,
              runId: run,
              operationId: randomUUID(),
              activityId: null,
              operation: "complete",
              revision: snapshot!.revision,
            },
            f.principal,
            f.file,
          ),
        /disabled/,
      );
      await assert.rejects(
        () =>
          submitBatch(
            f.repo,
            {
              campaignId: f.id,
              actorId: f.actor,
              runId: run,
              operationId: randomUUID(),
              operation: "reconcile-resources",
            },
            f.principal,
            f.file,
          ),
        /disabled/,
      );
      assert.throws(
        () => resetTest(f.repo, { campaignId:f.id,actorId:f.actor,runId:run,operationId:randomUUID(),previewHash:"a".repeat(64),confirmation:"Create Fresh Synthetic Test Baseline" }, f.principal, f.file),
        /disabled/,
      );
      assert.deepEqual(f.repo.get(f.id), snapshot);
    } finally {
      f.close();
    }
  });
  test("actual npm clean-campaign entrypoint creates a new mode, carries scoped ownership and never replaces the existing profile", async () => {
    const f = await simpleFixture();
    try {
      const old = structuredClone(f.old.repo.get(f.old.id));
      const result = execFileSync(
        process.platform === "win32" ? "npm.cmd" : "npm",
        [
          "run",
          "phase7:clean",
          "--",
          "--from",
          f.old.p.root,
          "--directory",
          join(f.root, "cli-clean"),
          "--backup",
          join(f.root, "cli-backup"),
          "--quiesced",
        ],
        {
          cwd: process.cwd(),
          encoding: "utf8",
          env: {
            ...process.env,
            RAVENLAND_PLAYER_GRANTS: JSON.stringify([
              {
                playerId: "owner",
                tokenHash: "a".repeat(64),
                grants: [{ campaignId: f.old.id, characterIds: [f.actor] }],
              },
            ]),
          },
        },
      );
      const report = JSON.parse(result.slice(result.indexOf("{\n"))),
        p = readProfile(report.profile),
        r = new SqliteCampaignRepository(p.database, { readOnly: true });
      try {
        assert.equal(simpleMode(r, p.campaignId), true);
        assert.ok(
          r.db
            .prepare(
              "SELECT 1 FROM phase7_schema_migrations WHERE version='009_simple_ai_gm'",
            )
            .get(),
        );
      } finally {
        r.close();
      }
      const grants = JSON.parse(
        readFileSync(join(p.root, "player-grants.json"), "utf8"),
      );
      assert.deepEqual(grants[0].grants, [
        { campaignId: p.campaignId, characterIds: [f.actor] },
      ]);
      assert.deepEqual(f.old.repo.get(f.old.id), old);
    } finally {
      f.close();
    }
  });
  test("simple Night advancement supplies an authoritative dated Chronicle receipt without procedural completion", async () => {
    const f = await simpleFixture();
    try {
      for (let i = 0; i < 4; i++)
        simpleAction(
          f.repo,
          {
            campaignId: f.id,
            actorId: f.actor,
            runId: testRun(f.repo, f.id)!.id,
            operationId: randomUUID(),
            revision: f.repo.get(f.id)!.revision,
            operation: "advance",
            reason: "The Table GM advances the scene.",
          },
          f.principal,
          f.file,
        );
      const s = f.repo.get(f.id)!.session;
      assert.equal(s.campaign.date, "2nd Springrise, 1165");
      assert.equal(s.calendarState!.elapsedQuarters, 4);
      const sources = chronicleSources(f.repo, f.id, "1st Springrise, 1165");
      assert.equal(sources.dayCompletion.nightCommitted, true);
      assert.equal(sources.completions.length, 4);
      assert.equal(
        f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get()!.n,
        0,
      );
    } finally {
      f.close();
    }
  });
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chronicleFixture, readyNight } from "./daily-chronicle-fixture";
import { executeRoll } from "../src/server/gameplay/roll-engine";
import {
  sharedConverse,
  sharedView,
  submitBatch,
} from "../src/server/gameplay/shared-play";
import {
  quarterView,
  writeStationarySession,
} from "../src/server/gameplay/completion";
import { sharedCompletionIntent } from "../src/lib/shared-completion-intent";
import { currentActivity, requests } from "../src/server/gameplay/roll-store";
import { queueProcedure } from "../src/server/gameplay/stationary-procedures";
function rolls(f: any) {
  for (const ch of f.repo.get(f.id)!.session.characters)
    for (const resource of ["food", "water"]) {
      const c = f.command({
        operation: "roll",
        actorId: ch.id,
        requestId: null,
        expression: { kind: "dice", expression: "D8" },
        resource,
      });
      executeRoll(f.repo, c, f.principal, f.file, () => 2);
      executeRoll(f.repo, c, f.principal, f.file, () => {
        throw Error("Retry rerolled");
      });
    }
}
function legacy(f: any) {
  const a = currentActivity(f.repo, f.id)!;
  for (const ch of f.repo.get(f.id)!.session.characters)
    for (const resource of ["food", "water"])
      queueProcedure(
        f.repo,
        f.id,
        a.id,
        ch.id,
        resource === "food" ? "daily-food" : "daily-water",
        { kind: "dice", expression: "D8" },
        [],
      );
}
function say(f: any, text: string) {
  return {
    type: "declare",
    ...f.command(),
    campaignRevision: f.repo.get(f.id)!.revision,
    activityRevision: currentActivity(f.repo, f.id)?.revision ?? null,
    text,
  };
}
test("the reported completion phrase reaches the service while quoted, negated and hypothetical commands remain conversation", () => {
  assert.deepEqual(
    sharedCompletionIntent(
      "Food rolls have been made, please complete the Night Quarter Day.",
      "Night",
    ),
    { error: null },
  );
  for (const t of [
    "Do not complete the Night Quarter-Day.",
    "Can we complete the Night Quarter Day?",
    'The NPC says "complete the Night Quarter-Day".',
    "If we complete the Night Quarter-Day, what follows?",
  ])
    assert.equal(sharedCompletionIntent(t, "Night"), null);
});
test("eight normal tagged resource rolls retire legacy daily checks and apply exactly one step-down each, without a second submission", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f, false);
    legacy(f);
    assert.equal(
      requests(f.repo, f.id).filter(
        (q) => q.procedure.startsWith("daily-") && q.status !== "superseded",
      ).length,
      8,
    );
    rolls(f);
    assert.equal(
      requests(f.repo, f.id).filter(
        (q) => q.procedure.startsWith("daily-") && q.status !== "superseded",
      ).length,
      0,
    );
    const v = sharedView(f.repo, f.id, f.actor, f.principal)!;
    assert.equal(v.resourceStatus.filter((x) => x.satisfied).length, 8);
    assert.equal(v.resourceStatus.filter((x) => x.receipt).length, 8);
    for (const ch of f.repo.get(f.id)!.session.characters) {
      assert.equal(ch.sheet!["res-food"], "D6");
      assert.equal(ch.sheet!["res-water"], "D6");
    }
    assert.equal(
      f.repo.db.prepare("SELECT count(*) n FROM phase7_shared_batches").get()!
        .n,
      0,
    );
    assert.equal(
      quarterView(f.repo, f.id)!.blockers.some((b) => b.kind === "shared-need"),
      false,
    );
  } finally {
    f.close();
  }
});
test("an unrelated D8 is not consumption; explicit reconciliation retires only checks backed by already-committed receipts and never replays effects", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f, false);
    executeRoll(
      f.repo,
      f.command({
        operation: "roll",
        actorId: f.actor,
        requestId: null,
        expression: { kind: "dice", expression: "D8" },
      }),
      f.principal,
      f.file,
      () => 2,
    );
    assert.equal(
      sharedView(f.repo, f.id, f.actor, f.principal)!.resourceStatus.filter(
        (x) => x.satisfied,
      ).length,
      0,
    );
    rolls(f);
    legacy(f);
    const before = structuredClone(f.repo.get(f.id)!.session.characters);
    const c = {
      campaignId: f.id,
      actorId: f.actor,
      runId: f.command().runId,
      operationId: randomUUID(),
      operation: "reconcile-resources",
      reason:
        "Review previously committed receipts without changing resources.",
    };
    const out = await submitBatch(f.repo, c, f.principal, f.file);
    assert.equal(out.reconciliation.retired, 8);
    await submitBatch(f.repo, c, f.principal, f.file);
    assert.deepEqual(f.repo.get(f.id)!.session.characters, before);
    assert.equal(
      requests(f.repo, f.id).filter(
        (q) => q.procedure.startsWith("daily-") && q.status !== "superseded",
      ).length,
      0,
    );
  } finally {
    f.close();
  }
});
test("blocked Night completion never calls a narrative provider or claims replenishment, and real warmth still gates Rose recovery", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f, false);
    legacy(f);
    rolls(f);
    const s = structuredClone(f.repo.get(f.id)!.session),
      rose = s.characters.find((ch) => ch.name.startsWith("Rose"))!;
    rose.sheet!["cond-cold"] = true;
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    let calls = 0;
    const out = await sharedConverse(
      f.repo,
      say(
        f,
        "Food rolls have been made, please complete the Night Quarter Day.",
      ),
      f.principal,
      f.file,
      async () => {
        calls++;
        return { text: "Night is complete; all resources replenished." };
      },
    );
    assert.equal(calls, 0);
    assert.equal(out.operationResult.status, "blocked");
    assert.match(out.text, /Rose.*Cold|warmth/);
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
    assert.equal(
      f.repo.get(f.id)!.session.characters.find((ch) => ch.id === rose.id)!
        .sheet!["cond-cold"],
      true,
    );
    f.quarter({
      operation: "warmth",
      characterId: rose.id,
      reason:
        "The Table GM confirms Rose is beside the established camp fire with real warmth.",
    });
    const c = f.command({ operation: "complete" });
    f.quarter(c);
    const after = f.repo.get(f.id)!;
    assert.equal(after.session.campaign.quarter, "Morning");
    f.quarter(c);
    assert.deepEqual(f.repo.get(f.id), after);
    for (const ch of after.session.characters)
      assert.equal(ch.sheet!["res-food"], "D6");
  } finally {
    f.close();
  }
});

test("GM confirmation of an ambiguous resource identity requires an already-applied matching effect, cannot invent dates, and does not change the die", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f, false);
    legacy(f);
    const result = executeRoll(
      f.repo,
      f.command({
        operation: "roll",
        actorId: f.actor,
        requestId: null,
        expression: { kind: "dice", expression: "D8" },
      }),
      f.principal,
      f.file,
      () => 6,
    );
    const card = f.repo.get(f.id)!.session.dice!.at(-1)!;
    assert.equal(card.phase7!.resource, undefined);
    assert.equal(card.phase7!.requestId, null);
    const before = structuredClone(f.repo.get(f.id)!.session.characters);
    const c = {
      campaignId: f.id,
      actorId: f.actor,
      runId: f.command().runId,
      operationId: randomUUID(),
      operation: "confirm-resource-receipt",
      rollIds: [card.id],
      resource: "food",
      effectAlreadyApplied: true,
      reason:
        "The Table GM confirms this saved D8 result was actual Food consumption; its six requires no step-down.",
    };
    await submitBatch(f.repo, c, f.principal, f.file);
    await submitBatch(f.repo, c, f.principal, f.file);
    assert.deepEqual(f.repo.get(f.id)!.session.characters, before);
    assert.equal(
      sharedView(f.repo, f.id, f.actor, f.principal)!.resourceStatus.filter(
        (x) => x.satisfied,
      ).length,
      1,
    );
    await assert.rejects(
      submitBatch(
        f.repo,
        { ...c, operationId: randomUUID(), resource: "water" },
        f.principal,
        f.file,
      ),
      /another resource/,
    );
    await assert.rejects(
      submitBatch(
        f.repo,
        { ...c, operationId: randomUUID() },
        { ...f.principal, playerId: "not-the-gm" },
        f.file,
      ),
      /Table GM/,
    );
  } finally {
    f.close();
  }
});

test("the last D6 food die can deplete while satisfying today once; resource dice cannot be pushed or treated as replenishment", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f, false);
    const s = structuredClone(f.repo.get(f.id)!.session);
    s.characters.find((ch) => ch.id === f.actor)!.sheet!["res-food"] = "D6";
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    const c = f.command({
      operation: "roll",
      actorId: f.actor,
      requestId: null,
      expression: { kind: "dice", expression: "D6" },
      resource: "food",
    });
    executeRoll(f.repo, c, f.principal, f.file, () => 1);
    executeRoll(f.repo, c, f.principal, f.file, () => {
      throw Error("rerolled");
    });
    assert.equal(
      f.repo.get(f.id)!.session.characters.find((ch) => ch.id === f.actor)!
        .sheet!["res-food"],
      "None",
    );
    const card = f.repo.get(f.id)!.session.dice!.at(-1)!;
    assert.notEqual(card.phase7!.pushAllowed, true);
    assert.equal(
      sharedView(f.repo, f.id, f.actor, f.principal)!.resourceStatus.find(
        (x) => x.characterId === f.actor && x.resource === "food",
      )!.satisfied,
      true,
    );
  } finally {
    f.close();
  }
});

test("accepting narrative outcomes cannot waive Rose’s actual Cold warmth requirement", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f, false);
    rolls(f);
    const s = structuredClone(f.repo.get(f.id)!.session),
      rose = s.characters.find((ch) => ch.name.startsWith("Rose"))!;
    rose.sheet!["cond-cold"] = true;
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    await submitBatch(
      f.repo,
      {
        campaignId: f.id,
        actorId: f.actor,
        runId: f.command().runId,
        operationId: randomUUID(),
        operation: "adjudicate",
        reason:
          "Accept the harmless fictional observations; do not claim warmth or any condition recovery.",
      },
      f.principal,
      f.file,
    );
    assert.ok(
      quarterView(f.repo, f.id)!.blockers.some((b) => b.kind === "warmth"),
    );
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
  } finally {
    f.close();
  }
});

test("a concrete Scouting request and its actual saved result can continue the scene without another mechanical controller", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f, false);
    const elyanna = f.repo
      .get(f.id)!
      .session.characters.find((ch) => ch.name === "Elyanna")!;
    const first = await sharedConverse(
      f.repo,
      say(
        f,
        "Elyanna identifies the uncertain sound beyond camp while keeping watch. Ask for an appropriate roll if it has meaningful stakes.",
      ),
      f.principal,
      f.file,
      async () => ({
        text: "To identify a concealed source beyond the visible roots, roll Scouting for Elyanna.",
        rolls: [
          {
            characterId: elyanna.id,
            skill: "Scouting",
            label: "Identify the concealed sound",
          },
        ],
      }),
    );
    assert.match(first.text, /roll Scouting/);
    executeRoll(
      f.repo,
      f.command({
        operation: "roll",
        actorId: elyanna.id,
        requestId: null,
        expression: {
          kind: "pool",
          attribute: "wits",
          skill: "Scouting",
          base: 2,
          skillDice: 1,
          gear: 0,
          artifacts: [],
        },
      }),
      f.principal,
      f.file,
      () => 6,
    );
    const saved = f.repo.get(f.id)!.session.dice!.at(-1)!;
    await sharedConverse(
      f.repo,
      say(f, "Continue from Elyanna’s saved Scouting result."),
      f.principal,
      f.file,
      async (context: any) => {
        assert.ok(
          context.history.some(
            (r: any) =>
              r.id === saved.id &&
              r.result.successes === saved.result.successes,
          ),
        );
        return {
          text: "She identifies the fox moving among the roots. Her saved observation establishes no threat or equipment effect.",
        };
      },
    );
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
  } finally {
    f.close();
  }
});

test("read-only resource diagnostics separate saved dice, applied receipts, daily checks and GM submissions without changing the profile", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f, false);
    legacy(f);
    rolls(f);
    const before = f.repo.get(f.id);
    const { resourceStatus } = await import(
      "../scripts/phase7-resource-status"
    );
    const report = resourceStatus(f.p.root);
    assert.equal(report.readOnly, true);
    assert.equal(report.consumption.length, 8);
    assert.equal(
      report.savedResourceCandidates.filter((r) => r.declaredResource).length,
      8,
    );
    assert.equal(report.pendingDailyChecks.length, 0);
    assert.equal(
      report.savedResourceCandidates.some((r) => r.submittedToGMBatches.length),
      false,
    );
    assert.deepEqual(f.repo.get(f.id), before);
  } finally {
    f.close();
  }
});

test("a reused non-completion operation ID cannot be mistaken for a committed Night receipt", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f);
    const s = structuredClone(f.repo.get(f.id)!.session),
      rose = s.characters.find((ch) => ch.name.startsWith("Rose"))!;
    rose.sheet!["cond-cold"] = true;
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    const c = f.command({
      operation: "warmth",
      characterId: rose.id,
      reason: "Rose warms beside the actual established camp fire.",
    });
    f.quarter(c);
    const out = await sharedConverse(
      f.repo,
      {
        ...say(f, "Please complete the Night Quarter Day."),
        operationId: c.operationId,
      },
      f.principal,
      f.file,
      async () => {
        throw Error("No provider should run");
      },
    );
    assert.notEqual(out.operationResult.status, "completed");
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
    assert.doesNotMatch(out.text, /quarter was committed/);
  } finally {
    f.close();
  }
});

test("Morning narration targets its actual completion receipt even if an older Evening narration remains pending", async () => {
  const f = await chronicleFixture();
  try {
    await readyNight(f);
    const c = f.command({ operation: "complete" }),
      result = f.quarter(c);
    const { narrateTransition } = await import(
      "../src/server/gameplay/transition-narration"
    );
    let calls = 0;
    await narrateTransition(
      f.repo,
      f.id,
      async (packet: any) => {
        calls++;
        assert.equal(packet.transition.from.quarter, "Night");
        assert.equal(packet.transition.to.quarter, "Morning");
        assert.equal(packet.clock.quarter, "Morning");
        assert.equal(
          packet.clock.date,
          f.repo.get(f.id)!.session.campaign.date,
        );
        return (
          "Morning begins on " +
          packet.transition.to.date +
          " after the committed Night."
        );
      },
      f.file,
      result.completionId,
    );
    assert.equal(calls, 1);
    assert.equal(
      f.repo.db
        .prepare(
          "SELECT status FROM phase7_transition_narrations WHERE completion_id=?",
        )
        .get(result.completionId)!.status,
      "complete",
    );
  } finally {
    f.close();
  }
});

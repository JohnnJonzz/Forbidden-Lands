import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { stationaryFixture } from "./phase7c-fixture";
import { requests, putRequest } from "../src/server/gameplay/roll-store";
import { executeRoll } from "../src/server/gameplay/roll-engine";
import { rollFailure } from "../src/server/gameplay/roll-errors";
const cold = (f: any, char = "pip") =>
  requests(f.repo, f.id).find(
    (r) =>
      r.procedure === "cold" &&
      r.characterId === char &&
      r.status !== "superseded",
  )!;
function command(f: any, q: any, operation = "roll", extra = {}) {
  return f.command({
    operation,
    activityId: q?.activityId ?? f.find("camp").activityId,
    actorId: q?.characterId ?? f.actor,
    requestId: q?.id ?? null,
    revision: q?.revision ?? null,
    ...extra,
  });
}
const act = (
  f: any,
  q: any,
  op = "roll",
  value = 6,
  extra = {},
  principal = f.principal,
) =>
  executeRoll(f.repo, command(f, q, op, extra), principal, f.file, () => value);
function campCold(f: any) {
  f.plan();
  f.roll("camp", 2);
  f.roll("camp", 2, "keep");
  f.roll("camp-mishap", 33);
}
test("repairs legacy null Cold metadata after actual Endurance is recorded, preserving the original failed campsite and Push history", async () => {
  const f = await stationaryFixture();
  try {
    let rec = f.repo.get(f.id)!;
    delete rec.session.characters.find((c) => c.id === "pip")!.sheet![
      "skill-endurance"
    ];
    f.repo.update(f.id, rec.revision, rec.session);
    campCold(f);
    let q = cold(f);
    assert.equal(q.expression, null);
    assert.match(q.review!, /Endurance.*skill-endurance/);
    // Reproduce the old Recheck bug: awaiting_roll plus null expression.
    q.status = "awaiting_roll";
    putRequest(f.repo, q);
    const before = f.repo.get(f.id)!;
    assert.throws(() => act(f, q), /Record actual Endurance/);
    assert.deepEqual(f.repo.get(f.id), before);
    act(f, q, "recheck");
    q = cold(f);
    assert.equal(q.status, "awaiting_mechanical_review");
    assert.equal(q.expression, null);
    rec = f.repo.get(f.id)!;
    rec.session.characters.find((c) => c.id === "pip")!.sheet![
      "skill-endurance"
    ] = "2";
    f.repo.update(f.id, rec.revision, rec.session);
    const dice = structuredClone(f.repo.get(f.id)!.session.dice);
    const parentId = q.dependencyId;
    act(f, q, "recheck");
    q = cold(f);
    assert.equal(q.dependencyId, parentId);
    assert.deepEqual(q.expression, {
      kind: "pool",
      attribute: "strength",
      skill: "Endurance",
      base: 3,
      skillDice: 2,
      gear: 0,
      artifacts: [],
    });
    assert.equal(q.pushEligible, true);
    assert.deepEqual(f.repo.get(f.id)!.session.dice, dice);
    act(f, q);
    assert.equal(cold(f).status, "resolved");
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Evening");
  } finally {
    f.close();
  }
});
test("four Cold requests use independent real pools, support legal Push and exactly-once damage/WP with receipt replay", async () => {
  const f = await stationaryFixture();
  try {
    let rec = f.repo.get(f.id)!;
    rec.session.characters.forEach((c, i) => {
      c.sheet!["skill-endurance"] = String(i);
    });
    f.repo.update(f.id, rec.revision, rec.session);
    campCold(f);
    for (const [i, ch] of f.repo.get(f.id)!.session.characters.entries())
      assert.equal((cold(f, ch.id).expression as any).skillDice, i);
    let q = cold(f);
    const c = command(f, q);
    const result = executeRoll(f.repo, c, f.principal, f.file, () => 2);
    const saved = structuredClone(
      f.repo.get(f.id)!.session.dice!.find((d) => d.id === result.rollId),
    );
    assert.equal(cold(f).status, "awaiting_push_decision");
    assert.equal(
      executeRoll(f.repo, c, f.principal, f.file, () => 6).replayed,
      true,
    );
    assert.deepEqual(
      f.repo.get(f.id)!.session.dice!.find((d) => d.id === result.rollId),
      saved,
    );
    q = cold(f);
    const push = command(f, q, "push");
    executeRoll(f.repo, push, f.principal, f.file, () => 1);
    const after = f.repo.get(f.id)!;
    const card = after.session.dice!.find((d) => d.id === result.rollId)!;
    assert.deepEqual(card.original, saved!.original);
    assert.equal(card.result.pushed, true);
    assert.equal(card.result.willpower, 3);
    assert.equal(card.result.attributeDamage, 3);
    assert.equal(cold(f).status, "resolved");
    assert.equal(
      after.session.characters.find((c) => c.id === "pip")!.sheet!["cond-cold"],
      true,
    );
    assert.equal(
      after.session.characters.find((c) => c.id === "pip")!.sheet!.injuries
        ?.length ?? 0,
      0,
    );
    executeRoll(f.repo, push, f.principal, f.file, () => 6);
    assert.deepEqual(f.repo.get(f.id), after);
    assert.throws(() => act(f, cold(f), "push"), /Push is not legal/);
    for (const ch of after.session.characters.filter((c) => c.id !== "pip"))
      act(f, cold(f, ch.id));
    assert.equal(
      requests(f.repo, f.id).filter(
        (r) => r.procedure === "cold" && r.status === "resolved",
      ).length,
      4,
    );
  } finally {
    f.close();
  }
});
test("blanket situational approval changes Skill Dice only; protective equipment and scoped house rulings stay distinct", async () => {
  const f = await stationaryFixture();
  try {
    let rec = f.repo.get(f.id)!;
    const itemId = randomUUID();
    rec.session.characters.find((c) => c.id === "pip")!.sheet!.gear = [
      { itemId, item: "Blanket", quantity: "1", weight: "Light", notes: "" },
    ];
    f.repo.update(f.id, rec.revision, rec.session);
    campCold(f);
    let q = cold(f);
    const sheet = structuredClone(
      f.repo.get(f.id)!.session.characters.find((c) => c.id === "pip")!.sheet,
    );
    const modifier = {
      kind: "situational",
      dice: "skill",
      value: 1,
      reason: "Rose wraps herself in her actual blanket for this Cold check.",
      itemId,
    };
    act(f, q, "modifier", 6, modifier);
    q = cold(f);
    assert.equal((q.expression as any).skillDice, 1);
    assert.equal((q.expression as any).gear, 0);
    assert.equal(q.scopedModifiers[0].authorizedBy, "trusted-local");
    assert.deepEqual(
      f.repo.get(f.id)!.session.characters.find((c) => c.id === "pip")!.sheet,
      sheet,
    );
    assert.throws(
      () => act(f, q, "modifier", 6, { ...modifier, dice: "gear" }),
      /Skill Dice/,
    );
    act(f, q, "clear-modifiers");
    q = cold(f);
    act(f, q, "modifier", 6, { ...modifier, kind: "equipment", dice: "gear" });
    q = cold(f);
    assert.equal((q.expression as any).gear, 1);
    act(f, q, "roll", 2);
    act(f, cold(f), "push", 6);
    assert.equal(cold(f).status, "resolved");
    assert.equal(cold(f).scopedModifiers[0].kind, "equipment");
    assert.deepEqual(
      f.repo.get(f.id)!.session.characters.find((c) => c.id === "pip")!.sheet,
      sheet,
    );
  } finally {
    f.close();
  }
});
test("unauthorized or unexplained changed pools fail before RNG; compatible miscellaneous Endurance can be reviewed and linked without reroll", async () => {
  const f = await stationaryFixture();
  try {
    campCold(f);
    let q = cold(f);
    const expression = { ...(q.expression as any), gear: 1 };
    let calls = 0;
    assert.throws(
      () =>
        executeRoll(
          f.repo,
          command(f, q, "roll", { expression }),
          f.principal,
          f.file,
          () => {
            calls++;
            return 6;
          },
        ),
      /differ from the verified/,
    );
    assert.equal(calls, 0);
    assert.equal(
      rollFailure(new Error("Wrong skill pool or modifiers")).code,
      "pool_mismatch",
    );
    const ordinary = {
      ...f.principal,
      mode: "player" as const,
      playerId: "ordinary",
    };
    assert.throws(
      () =>
        act(
          f,
          q,
          "modifier",
          6,
          {
            kind: "situational",
            dice: "skill",
            value: 1,
            itemId: null,
            reason: "An unauthorized blanket bonus is rejected.",
          },
          ordinary,
        ),
      /actual Table GM/,
    );
    const utility = act(f, null, "roll", 2, {
      actorId: "pip",
      expression: q.expression,
    });
    const card = f.repo
      .get(f.id)!
      .session.dice!.find((d) => d.id === utility.rollId)!;
    const original = structuredClone(card.original);
    act(f, q, "link", 6, {
      rollId: card.id,
      rollRevision: card.phase7!.revision,
    });
    assert.equal(cold(f).savedRollId, card.id);
    assert.deepEqual(
      f.repo.get(f.id)!.session.dice!.find((d) => d.id === card.id)!.original,
      original,
    );
    assert.equal(cold(f).status, "awaiting_push_decision");
    assert.throws(
      () =>
        act(f, cold(f, "brom"), "link", 6, {
          rollId: card.id,
          rollRevision: f.repo
            .get(f.id)!
            .session.dice!.find((d) => d.id === card.id)!.phase7!.revision,
        }),
      /Wrong activity|another procedure|already/,
    );
  } finally {
    f.close();
  }
});
test("transaction failure and stale revision preserve the pending Cold decision; retry checks the same receipt before any new RNG", async () => {
  const f = await stationaryFixture();
  try {
    campCold(f);
    let q = cold(f);
    act(f, q, "roll", 2);
    q = cold(f);
    const push = command(f, q, "push"),
      before = structuredClone(f.repo.get(f.id)),
      beforeRequest = structuredClone(q);
    f.repo.db.exec(
      "CREATE TEMP TRIGGER cold_test_failure BEFORE INSERT ON phase7_roll_commands BEGIN SELECT RAISE(ABORT,'Controlled transaction fault'); END",
    );
    assert.throws(
      () => executeRoll(f.repo, push, f.principal, f.file, () => 1),
      /Controlled transaction fault/,
    );
    assert.deepEqual(f.repo.get(f.id), before);
    assert.deepEqual(cold(f), beforeRequest);
    f.repo.db.exec("DROP TRIGGER cold_test_failure");
    executeRoll(f.repo, push, f.principal, f.file, () => 6);
    const after = structuredClone(f.repo.get(f.id));
    assert.equal(
      executeRoll(f.repo, push, f.principal, f.file, () => {
        throw Error("No new RNG during replay");
      }).replayed,
      true,
    );
    assert.deepEqual(f.repo.get(f.id), after);
    assert.throws(
      () => act(f, cold(f, "brom"), "roll", 6, { revision: 999 }),
      /revision changed/,
    );
    assert.deepEqual(f.repo.get(f.id), after);
  } finally {
    f.close();
  }
});
test("Cold follow-ups permit the existing Evening completion service once each independent obligation is resolved", async () => {
  const f = await stationaryFixture();
  try {
    campCold(f);
    f.roll("forage");
    f.roll("watch");
    for (const ch of f.repo.get(f.id)!.session.characters)
      act(f, cold(f, ch.id));
    f.quarter({
      operation: "encounter",
      disposition: "synthetic-waiver",
      reason: "Explicit current synthetic acceptance waiver.",
    });
    const c = f.command({ operation: "complete" });
    const { executeQuarter } = await import(
      "../src/server/gameplay/completion"
    );
    executeQuarter(f.repo, c, f.principal, f.file);
    const after = f.repo.get(f.id)!;
    assert.equal(after.session.campaign.quarter, "Night");
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get()!.n,
      1,
    );
    assert.equal(after.session.journal.length, 1);
    executeQuarter(f.repo, c, f.principal, f.file);
    assert.deepEqual(f.repo.get(f.id), after);
    assert.equal(
      f.repo.db
        .prepare("SELECT model_calls FROM phase7_transition_narrations")
        .get()!.model_calls,
      0,
    );
  } finally {
    f.close();
  }
});
test("reviewed recovery of an already pushed Cold pool keeps committed WP/damage and original faces without pushing again", async () => {
  const f = await stationaryFixture();
  try {
    campCold(f);
    const q = cold(f);
    const sequence = [1, 2, 2];
    const saved = executeRoll(
      f.repo,
      command(f, null, "roll", {
        actorId: q.characterId,
        expression: q.expression,
      }),
      f.principal,
      f.file,
      () => sequence.shift() ?? 2,
    );
    let rec = f.repo.get(f.id)!,
      card = rec.session.dice!.find((d) => d.id === saved.rollId)!;
    // Emulate a legitimate historical unbound Push with the authoritative shared dice engine.
    card.phase7!.pushAllowed = true;
    const { applyDiceCommand } = await import("../src/lib/dice/engine");
    const s = applyDiceCommand(
      rec.session,
      {
        type: "push",
        campaignId: f.id,
        actionId: randomUUID(),
        rollId: card.id,
      },
      { lookup: () => null, adjacent: () => false, calibrated: false },
      new Date().toISOString(),
      () => 6,
    );
    card = s.dice!.find((d) => d.id === card.id)!;
    card.phase7!.revision++;
    card.phase7!.pushAllowed = false;
    f.repo.db.exec("BEGIN IMMEDIATE");
    (await import("../src/server/gameplay/completion")).writeStationarySession(
      f.repo,
      f.id,
      s,
    );
    f.repo.db.exec("COMMIT");
    assert.equal(card.result.attributeDamage, 1);
    assert.equal(card.result.willpower, 1);
    const before = structuredClone(f.repo.get(f.id)!.session.characters),
      original = structuredClone(card.original);
    act(f, q, "link", 6, {
      rollId: card.id,
      rollRevision: card.phase7!.revision,
    });
    assert.equal(cold(f).status, "resolved");
    assert.deepEqual(f.repo.get(f.id)!.session.characters, before);
    assert.deepEqual(
      f.repo.get(f.id)!.session.dice!.find((d) => d.id === card.id)!.original,
      original,
    );
    assert.equal(cold(f).interventions.length, 1);
    assert.throws(() => act(f, cold(f), "push"), /Push is not legal/);
  } finally {
    f.close();
  }
});
test("a Table GM cannot retroactively authorize a modifier to fit an already known miscellaneous outcome", async () => {
  const f = await stationaryFixture();
  try {
    campCold(f);
    let q = cold(f);
    const expression = { ...(q.expression as any), skillDice: 1 };
    const result = act(f, null, "roll", 6, {
      actorId: q.characterId,
      expression,
    });
    const card = f.repo
      .get(f.id)!
      .session.dice!.find((d) => d.id === result.rollId)!;
    act(f, q, "modifier", 6, {
      kind: "situational",
      dice: "skill",
      value: 1,
      itemId: null,
      reason: "A new situational decision made after the result was known.",
    });
    q = cold(f);
    assert.ok(q.scopedModifiers[0].authorizedAt > card.createdAt);
    assert.throws(
      () =>
        act(f, q, "link", 6, {
          rollId: card.id,
          rollRevision: card.phase7!.revision,
        }),
      /not authorized when/,
    );
    assert.equal(cold(f).savedRollId, null);
    assert.deepEqual(
      f.repo.get(f.id)!.session.dice!.find((d) => d.id === card.id)!.original,
      card.original,
    );
  } finally {
    f.close();
  }
});

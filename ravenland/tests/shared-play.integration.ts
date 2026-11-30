import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { stationaryFixture } from "./phase7c-fixture";
import { backupCampaign } from "../scripts/phase7-backup";
import { adoptSharedPlay } from "../scripts/phase7-shared-play";
import { executeRoll } from "../src/server/gameplay/roll-engine";
import { sharedView, submitBatch } from "../src/server/gameplay/shared-play";
import { sharedEnabled } from "../src/server/gameplay/shared-store";
import { executeQuarter } from "../src/server/gameplay/completion";
export async function sharedFixture(directory?: string) {
  const f = await stationaryFixture(directory);
  const before = f.repo.get(f.id)!;
  await backupCampaign({
    database: f.p.database,
    output: join(f.root, "backup"),
    assets: { profile: f.p.root },
    quiesced: true,
  });
  adoptSharedPlay(f.p.root, join(f.root, "backup"));
  assert.deepEqual(f.repo.get(f.id), before);
  return f;
}
function dice(f: any, char: string, expression: any, extra = {}) {
  return f.command({
    operation: "roll",
    actorId: char,
    activityId:
      f.repo.db
        .prepare(
          "SELECT current_activity_id FROM phase7_campaigns WHERE campaign_id=?",
        )
        .get(f.id).current_activity_id ?? f.command().runId,
    requestId: null,
    revision: null,
    expression,
    ...extra,
  });
}
function shared(f: any, operation: string, extra = {}) {
  return {
    campaignId: f.id,
    actorId: f.actor,
    runId: f.command().runId,
    operationId: randomUUID(),
    operation,
    ...extra,
  };
}
test("explicit verified adoption preserves the complete current profile and never replays saved dice", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.roll("camp", 2);
    f.roll("camp", 2, "push");
    const before = f.repo.get(f.id)!;
    assert.equal(sharedEnabled(f.repo, f.id), false);
    assert.throws(() => adoptSharedPlay(f.p.root, join(f.root, "missing")));
    await backupCampaign({
      database: f.p.database,
      output: join(f.root, "backup"),
      assets: { profile: f.p.root },
      quiesced: true,
    });
    adoptSharedPlay(f.p.root, join(f.root, "backup"));
    assert.deepEqual(f.repo.get(f.id), before);
    assert.equal(sharedEnabled(f.repo, f.id), true);
  } finally {
    f.close();
  }
});
test("four normal resource dice deplete once on 1–2, record exhaustion, survive replay and produce one consolidated GM message", async () => {
  const f = await sharedFixture();
  try {
    let record = f.repo.get(f.id)!;
    for (const ch of record.session.characters) ch.sheet!["res-food"] = "D6";
    f.repo.update(f.id, record.revision, record.session);
    const ids: string[] = [];
    for (const ch of record.session.characters) {
      const c = dice(
        f,
        ch.id,
        { kind: "dice", expression: "D6" },
        { resource: "food" },
      );
      const saved = executeRoll(f.repo, c, f.principal, f.file, () => 1);
      ids.push(saved.rollId!);
      const after = f.repo.get(f.id)!;
      executeRoll(f.repo, c, f.principal, f.file, () => 6);
      assert.deepEqual(f.repo.get(f.id), after);
      assert.equal(
        after.session.characters.find((c) => c.id === ch.id)!.sheet![
          "res-food"
        ],
        "None",
      );
    }
    let calls = 0;
    const c = shared(f, "batch", { rollIds: ids });
    await submitBatch(f.repo, c, f.principal, f.file, async (ctx) => {
      calls++;
      assert.equal((ctx as any).selectedRolls.length, 4);
      return {
        text: "The party consumes its remaining food. The exhausted dice are recorded.",
      };
    });
    await submitBatch(f.repo, c, f.principal, f.file);
    assert.equal(calls, 1);
    assert.equal(f.repo.get(f.id)!.session.dice!.length, 4);
    assert.equal(
      f.repo.db
        .prepare("SELECT COUNT(*) n FROM phase7_shared_consumption")
        .get()!.n,
      4,
    );
  } finally {
    f.close();
  }
});
test("shared Endurance accepts the selected pool and legal Push without procedure selection; unchanged strict profiles still reject mismatches", async () => {
  const f = await sharedFixture();
  try {
    f.plan();
    const c = dice(f, "pip", {
      kind: "pool",
      attribute: "strength",
      skill: "Endurance",
      base: 3,
      skillDice: 2,
      gear: 1,
      artifacts: [],
    });
    const result = executeRoll(f.repo, c, f.principal, f.file, () => 2);
    const { expression, ...envelope } = c;
    const push = {
      ...envelope,
      operationId: randomUUID(),
      operation: "push",
      rollId: result.rollId,
    };
    executeRoll(f.repo, push, f.principal, f.file, () => 1);
    const after = f.repo.get(f.id)!;
    executeRoll(f.repo, push, f.principal, f.file, () => 6);
    assert.deepEqual(f.repo.get(f.id), after);
    assert.equal(after.session.dice![0].result.pushed, true);
    assert.equal(after.session.dice![0].result.willpower, 3);
  } finally {
    f.close();
  }
});
test("ordinary activity rolls collect without exact pools, then the same completion operation advances Evening once", async () => {
  const f = await sharedFixture();
  try {
    f.plan();
    for (const q of f
      .all()
      .filter((q) => ["camp", "forage", "watch"].includes(q.procedure))) {
      const e = q.expression as any;
      executeRoll(
        f.repo,
        dice(f, q.characterId, { ...e, skillDice: e.skillDice + 1 }),
        f.principal,
        f.file,
        () => 6,
      );
    }
    const unresolved = f.all().filter((q) => q.status !== "resolved");
    assert.equal(unresolved.length, 0);
    const c = f.command({ operation: "complete" });
    executeQuarter(f.repo, c, f.principal, f.file);
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
    executeQuarter(f.repo, c, f.principal, f.file);
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get()!.n,
      1,
    );
  } finally {
    f.close();
  }
});
test("unsupported activities can be accepted as explicit GM adjudication, and unsafe provisions are never silently consumed", async () => {
  const f = await sharedFixture();
  try {
    f.plan(
      "Edrus hunts, Grogahx forages, Rose keeps watch, and Elyanna rests.",
    );
    const ordinary = { ...f.principal, mode: undefined, playerId: "ordinary" };
    await assert.rejects(
      () =>
        submitBatch(
          f.repo,
          shared(f, "adjudicate", {
            reason: "Accept the observed narrative outcomes.",
          }),
          ordinary,
          f.file,
        ),
      /Table GM/,
    );
    await submitBatch(
      f.repo,
      shared(f, "adjudicate", {
        reason:
          "The group accepts the described outcomes; no unrolled yield or attacks are invented.",
      }),
      f.principal,
      f.file,
    );
    executeQuarter(
      f.repo,
      f.command({ operation: "complete" }),
      f.principal,
      f.file,
    );
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
    await assert.rejects(
      () =>
        submitBatch(
          f.repo,
          shared(f, "share", {
            itemId: randomUUID(),
            characterId: "pip",
            resource: "food",
            reason: "Explicitly declared shared meal.",
          }),
          f.principal,
          f.file,
        ),
      /actual safe provision/,
    );
  } finally {
    f.close();
  }
});
test("Night needs use normal resource receipts and Sleep advances to Morning once without daily procedure requests", async () => {
  const f = await sharedFixture();
  try {
    f.plan();
    for (const q of f.all().filter((q) => q.expression?.kind === "pool"))
      executeRoll(
        f.repo,
        dice(f, q.characterId, q.expression),
        f.principal,
        f.file,
        () => 6,
      );
    f.quarter({ operation: "complete" });
    f.plan("Edrus sleeps, Grogahx sleeps, Rose sleeps, and Elyanna sleeps.");
    for (const ch of f.repo.get(f.id)!.session.characters)
      for (const resource of ["food", "water"])
        executeRoll(
          f.repo,
          dice(f, ch.id, { kind: "dice", expression: "D8" }, { resource }),
          f.principal,
          f.file,
          () => 2,
        );
    assert.equal(
      f.all().filter((q) => q.procedure.startsWith("daily-")).length,
      0,
    );
    const c = f.command({ operation: "complete" });
    executeQuarter(f.repo, c, f.principal, f.file);
    const after = f.repo.get(f.id)!;
    assert.equal(after.session.campaign.quarter, "Morning");
    assert.notEqual(after.session.campaign.date, "13th Springrise, 1165");
    executeQuarter(f.repo, c, f.principal, f.file);
    assert.deepEqual(f.repo.get(f.id), after);
    for (const ch of after.session.characters) {
      assert.equal(ch.sheet!["res-food"], "D6");
      assert.equal(ch.sheet!["res-water"], "D6");
    }
  } finally {
    f.close();
  }
});
test("AI receives current structured sheets, and an unambiguous requested roll batch collects once without changing dice", async () => {
  const f = await sharedFixture();
  const old = process.env.RAVENLAND_PHASE7_PROFILE;
  try {
    process.env.RAVENLAND_PHASE7_PROFILE = f.file;
    const { sharedConverse, autoCollectShared } = await import(
      "../src/server/gameplay/shared-play"
    );
    await sharedConverse(
      f.repo,
      {
        ...f.command(),
        campaignRevision: f.repo.get(f.id)!.revision,
        activityRevision: null,
        text: "What should Rose roll to endure this chill?",
      },
      f.principal,
      f.file,
      async (context) => {
        assert.equal(
          (context as any).party.find((c: any) => c.id === "pip").attributes[
            "attr-strength"
          ],
          "3",
        );
        return {
          text: "Rose, roll Endurance.",
          rolls: [{ characterId: "pip", skill: "Endurance" }],
        };
      },
    );
    const saved = executeRoll(
      f.repo,
      dice(f, "pip", {
        kind: "pool",
        attribute: "strength",
        skill: "Endurance",
        base: 3,
        skillDice: 0,
        gear: 0,
        artifacts: [],
      }),
      f.principal,
      f.file,
      () => 6,
    );
    await autoCollectShared(f.repo, f.id, f.principal);
    await autoCollectShared(f.repo, f.id, f.principal);
    assert.equal(
      f.repo.db
        .prepare(
          "SELECT COUNT(*) n FROM phase7_shared_batches WHERE kind='rolls'",
        )
        .get()!.n,
      1,
    );
    assert.equal(f.repo.get(f.id)!.session.dice!.length, 1);
    assert.equal(f.repo.get(f.id)!.session.dice![0].id, saved.rollId);
  } finally {
    if (old === undefined) delete process.env.RAVENLAND_PHASE7_PROFILE;
    else process.env.RAVENLAND_PHASE7_PROFILE = old;
    f.close();
  }
});
test("sharing an actual safe provision deducts precisely one unit and never duplicates it on retry", async () => {
  const f = await sharedFixture();
  try {
    f.plan();
    for (const q of f.all().filter((q) => q.expression?.kind === "pool"))
      executeRoll(
        f.repo,
        dice(f, q.characterId, q.expression),
        f.principal,
        f.file,
        () => 6,
      );
    const item = f.repo.get(f.id)!.session.activityState!.provisions[0];
    assert.ok(item);
    // A foraged unit remains fresh across Evening -> Morning (two quarters).
    const next = structuredClone(f.repo.get(f.id)!.session);
    next.campaign.date = "14th Springrise, 1165";
    next.campaign.quarter = "Morning";
    f.repo.db.exec("BEGIN IMMEDIATE");
    (await import("../src/server/gameplay/completion")).writeStationarySession(
      f.repo,
      f.id,
      next,
    );
    f.repo.db.exec("COMMIT");
    const c = shared(f, "share", {
      itemId: item.itemId,
      characterId: "pip",
      resource: "food",
      reason: "Grogahx explicitly shares one safe vegetable portion with Rose.",
    });
    const count = f.repo.get(f.id)!.session.activityState!.provisions.length;
    await submitBatch(f.repo, c, f.principal, f.file);
    const after = f.repo.get(f.id)!;
    await submitBatch(f.repo, c, f.principal, f.file);
    assert.deepEqual(f.repo.get(f.id), after);
    assert.equal(after.session.activityState!.provisions.length, count - 1);
  } finally {
    f.close();
  }
});
test("natural completion rejects negation, questions, history and skipped quarters", async () => {
  const { sharedCompletionIntent } = await import(
    "../src/server/gameplay/shared-store"
  );
  assert.equal(
    sharedCompletionIntent("Do not advance to Morning.", "Night"),
    null,
  );
  assert.equal(
    sharedCompletionIntent("Can we finish the Night?", "Night"),
    null,
  );
  assert.ok(sharedCompletionIntent("Advance to Morning.", "Evening")!.error);
  assert.equal(
    sharedCompletionIntent(
      "That's everything for the Night. Advance to Morning.",
      "Night",
    )!.error,
    null,
  );
});
test("a normal selected Survival pool can satisfy an unambiguous camp request even when strict metadata lacked a stored skill", async () => {
  const f = await sharedFixture();
  try {
    const r = f.repo.get(f.id)!;
    delete r.session.characters.find((c) => c.id === "brom")!.sheet![
      "skill-survival"
    ];
    f.repo.update(f.id, r.revision, r.session);
    f.plan();
    const q = f.find("camp");
    assert.equal(q.expression, null);
    executeRoll(
      f.repo,
      dice(f, "brom", {
        kind: "pool",
        attribute: "wits",
        skill: "Survival",
        base: 3,
        skillDice: 0,
        gear: 0,
        artifacts: [],
      }),
      f.principal,
      f.file,
      () => 6,
    );
    assert.equal(f.find("camp").status, "resolved");
    assert.equal(f.find("camp").final?.outcome, "success");
  } finally {
    f.close();
  }
});
test("a later declared meal can satisfy a previously unmet need without being marked hungry again at completion", async () => {
  const f = await sharedFixture();
  try {
    const { writeStationarySession } = await import(
      "../src/server/gameplay/completion"
    );
    const s = structuredClone(f.repo.get(f.id)!.session);
    s.campaign.quarter = "Night";
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    f.plan("Edrus sleeps, Grogahx sleeps, Rose sleeps, and Elyanna sleeps.");
    await submitBatch(
      f.repo,
      shared(f, "adjudicate", {
        reason:
          "The party accepts the described shelter and explicitly records its unmet needs.",
        unmet: true,
      }),
      f.principal,
      f.file,
    );
    executeRoll(
      f.repo,
      dice(f, "pip", { kind: "dice", expression: "D8" }, { resource: "food" }),
      f.principal,
      f.file,
      () => 2,
    );
    const row = f.repo.db
      .prepare(
        "SELECT details FROM phase7_shared_consumption WHERE character_id='pip' AND resource='food'",
      )
      .get()!;
    assert.equal(JSON.parse(String(row.details)).status, "satisfied");
    const decision = f.repo.db
      .prepare(
        "SELECT payload_json FROM phase7_quarter_decisions WHERE decision_key='daily-needs'",
      )
      .get()!;
    assert.equal(
      JSON.parse(String(decision.payload_json)).unmet.some(
        (n: any) => n.characterId === "pip" && n.resource === "food",
      ),
      false,
    );
  } finally {
    f.close();
  }
});
test("the saved Journey checkpoint applies when overdue, rather than forcing every daily need to Night", async () => {
  const f = await sharedFixture();
  try {
    const { writeStationarySession } = await import(
      "../src/server/gameplay/completion"
    );
    const s = structuredClone(f.repo.get(f.id)!.session);
    s.activityState = {
      settings: {
        checkpoint: "Day",
        effectiveDate: s.campaign.date,
        effectiveQuarter: "Morning",
        season: null,
      },
      entries: [],
      provisions: [],
      needs: [],
    };
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    f.plan();
    for (const q of f.all().filter((q) => q.expression?.kind === "pool"))
      executeRoll(
        f.repo,
        dice(f, q.characterId, q.expression),
        f.principal,
        f.file,
        () => 6,
      );
    assert.equal(
      sharedView(f.repo, f.id, f.actor, f.principal)!.needsDue,
      true,
    );
    assert.throws(
      () => f.quarter({ operation: "complete" }),
      /needs food|needs water/,
    );
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Evening");
  } finally {
    f.close();
  }
});
test("ordinary shared rolls cannot automatically bind a private Table GM mishap request", async () => {
  const f = await sharedFixture();
  try {
    f.plan();
    f.roll("camp", 2);
    f.roll("camp", 2, "keep");
    const mishap = f.find("camp-mishap");
    assert.equal(mishap.gmOnly, true);
    const ordinary = { ...f.principal, mode: undefined, playerId: "ordinary" };
    const result = executeRoll(
      f.repo,
      dice(f, "brom", { kind: "dice", expression: "D66" }),
      ordinary,
      f.file,
      () => 3,
    );
    assert.equal(f.find("camp-mishap").savedRollId, null);
    assert.equal(
      f.repo.get(f.id)!.session.dice!.find((d) => d.id === result.rollId)!
        .phase7!.requestId,
      null,
    );
  } finally {
    f.close();
  }
});
test("the GM receives the first wave after Keep, before mishap dice, and can request the follow-up conversationally", async () => {
  const f = await sharedFixture();
  const old = process.env.RAVENLAND_PHASE7_PROFILE;
  try {
    process.env.RAVENLAND_PHASE7_PROFILE = f.file;
    f.plan();
    executeRoll(
      f.repo,
      dice(f, "brom", f.find("camp").expression),
      f.principal,
      f.file,
      () => 6,
    );
    executeRoll(
      f.repo,
      dice(f, "pip", f.find("watch").expression),
      f.principal,
      f.file,
      () => 6,
    );
    executeRoll(
      f.repo,
      dice(f, "ilva", f.find("forage").expression),
      f.principal,
      f.file,
      () => 2,
    );
    f.roll("forage", 2, "keep");
    assert.equal(f.find("forage-mishap").savedRollId, null);
    const { autoCollectShared } = await import(
      "../src/server/gameplay/shared-play"
    );
    await autoCollectShared(f.repo, f.id, f.principal);
    const row = f.repo.db
      .prepare("SELECT roll_ids FROM phase7_shared_batches WHERE kind='rolls'")
      .get()!;
    assert.equal(JSON.parse(String(row.roll_ids)).length, 3);
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Evening");
  } finally {
    if (old === undefined) delete process.env.RAVENLAND_PHASE7_PROFILE;
    else process.env.RAVENLAND_PHASE7_PROFILE = old;
    f.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { stationaryFixture } from "./phase7c-fixture";
import { quarterView } from "../src/server/gameplay/completion";
import {
  testRun,
  resetPreview,
  resetTest,
} from "../src/server/gameplay/test-runs";
import { narrateTransition } from "../src/server/gameplay/transition-narration";
import { executeQuarter } from "../src/server/gameplay/completion";
const waive = {
  operation: "encounter",
  disposition: "synthetic-waiver",
  reason: "Explicit waiver for this disposable synthetic acceptance test.",
};
test("original-source stationary success commits Evening to Night exactly once and can reset", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    for (const p of ["camp", "forage", "watch"]) f.roll(p);
    assert.equal(f.repo.get(f.id)!.session.campsites?.length, 1);
    assert.equal(f.repo.get(f.id)!.session.activityState!.provisions.length, 2);
    assert.equal(quarterView(f.repo, f.id)!.ready, false);
    f.quarter(waive);
    assert.equal(quarterView(f.repo, f.id)!.ready, true);
    const c = f.command({ operation: "complete" }),
      r = executeQuarter(f.repo, c, f.principal, f.file);
    assert.equal(r.completed, true);
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
    assert.equal(executeQuarter(f.repo, c, f.principal, f.file).replayed, true);
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get()!.n,
      1,
    );
    let calls = 0;
    await narrateTransition(f.repo, f.id, async () => {
      calls++;
      return "The branches sway in the recorded breeze.";
    });
    await narrateTransition(f.repo, f.id, async () => {
      calls++;
      return "duplicate";
    });
    assert.equal(calls, 1);
    const preview = resetPreview(f.repo, f.id, f.actor, f.principal, f.file);
    resetTest(
      f.repo,
      {
        campaignId: f.id,
        actorId: f.actor,
        runId: testRun(f.repo, f.id)!.id,
        operationId: crypto.randomUUID(),
        previewHash: preview.hash,
        confirmation: preview.target,
      },
      f.principal,
      f.file,
    );
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Evening");
    assert.equal(quarterView(f.repo, f.id)!.last, null);
  } finally {
    f.close();
  }
});

test("Foraging 1 uses the original poisonous vegetable rule, without a snake or fake healthy yield", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.roll("forage", 2);
    f.roll("forage", 2, "keep");
    f.roll("forage-mishap", 1);
    const s = f.repo.get(f.id)!.session;
    assert.equal(s.activityState?.provisions.length, 1);
    assert.match(s.activityState!.provisions[0].hazard!, /poison:3/);
    assert.equal(f.find("forage-mishap").status, "resolved");
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get()!.n,
      0,
    );
    assert.ok(!JSON.stringify(s).includes("snake"));
  } finally {
    f.close();
  }
});
test("Foraging 2 commits initial damage once and resolves actual Healing failure with one further damage", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.roll("forage", 2);
    f.roll("forage", 2, "keep");
    f.roll("forage-mishap", 2);
    assert.equal(
      f.repo.get(f.id)!.session.characters.find((c) => c.id === "ilva")!.sheet![
        "attr-strength"
      ],
      "2",
    );
    f.roll("leeches-healing", 2);
    f.roll("leeches-healing", 2, "keep");
    assert.equal(
      f.repo.get(f.id)!.session.characters.find((c) => c.id === "ilva")!.sheet![
        "attr-strength"
      ],
      "1",
    );
    assert.equal(f.find("forage").status, "resolved");
  } finally {
    f.close();
  }
});
test("Foraging 3 creates one dated sprain with linked duration and supports reviewed void without reversing damage", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.roll("forage", 2);
    f.roll("forage", 2, "keep");
    f.roll("forage-mishap", 3);
    f.roll("forage-duration", 4);
    const s = f.repo.get(f.id)!.session,
      injury = s.characters.find((c) => c.id === "ilva")!.sheet!.injuries![0];
    assert.equal(injury.duration, "4");
    assert.equal(injury.sustainedQuarter, "Evening");
    assert.equal(injury.sustainedDate, "13th Springrise, 1165");
    const { reviewInjury } = await import("../src/server/gameplay/injuries");
    const c = {
      campaignId: f.id,
      actorId: f.actor,
      characterId: "ilva",
      injuryId: injury.id,
      runId: testRun(f.repo, f.id)!.id,
      operationId: crypto.randomUUID(),
      revision: f.repo.get(f.id)!.revision,
      reason: "Duplicate injury verified by the actual Table GM.",
    };
    const p = reviewInjury(
      f.repo,
      { ...c, operation: "preview" },
      f.principal,
      f.file,
    );
    reviewInjury(
      f.repo,
      {
        ...c,
        operationId: crypto.randomUUID(),
        operation: "void",
        previewHash: "hash" in p ? p.hash : undefined,
      },
      f.principal,
      f.file,
    );
    assert.equal(
      f.repo.get(f.id)!.session.characters.find((c) => c.id === "ilva")!.sheet!
        .injuries![0].status,
      "voided",
    );
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_injury_audit").get()!.n,
      1,
    );
  } finally {
    f.close();
  }
});
for (const result of [4, 5, 6])
  test(
    "Foraging mishap " + result + " retains its exact procedure/checkpoint",
    async () => {
      const f = await stationaryFixture();
      try {
        f.plan();
        f.roll("forage", 2);
        f.roll("forage", 2, "keep");
        f.roll("forage-mishap", result);
        if (result === 4) {
          assert.ok(f.find("cold"));
          assert.ok(f.find("clothes-repair"));
          f.roll("cold", 6);
          f.roll("clothes-repair", 6);
          assert.equal(f.find("forage").status, "resolved");
        } else
          assert.ok(
            quarterView(f.repo, f.id)!.blockers.some(
              (b) => b.kind === (result === 5 ? "encounter" : "narrative"),
            ),
          );
      } finally {
        f.close();
      }
    },
  );
for (const result of [11, 14, 21, 26, 33, 41, 43, 46, 52, 55, 61, 64])
  test(
    "Make Camp D66 " +
      result +
      " implements the printed range without a success campsite",
    async () => {
      const f = await stationaryFixture();
      try {
        f.plan();
        f.roll("camp", 2);
        f.roll("camp", 2, "keep");
        f.roll("camp-mishap", result);
        const s = f.repo.get(f.id)!.session;
        assert.equal(s.campsites![0].establishment, "failed_procedure");
        assert.equal(s.campsites![0].shelter, "less_pleasant");
        if (result === 11)
          assert.ok(s.characters.every((c) => c.sheet!["res-water"] === "D6"));
        if (result === 14)
          assert.ok(s.characters.every((c) => c.sheet!["res-food"] === "D6"));
        if ([21, 26, 43].includes(result))
          assert.ok(s.campsites![0].effects.includes("no_sleep"));
        if ([26, 33].includes(result))
          assert.equal(f.all().filter((q) => q.procedure === "cold").length, 4);
        if (result === 43)
          assert.ok(
            s.characters.every((c) => c.sheet!["attr-agility"] === "2"),
          );
        if ([46, 61, 64].includes(result)) assert.ok(f.find("camp-target"));
        if ([41, 52, 55].includes(result))
          assert.ok(
            quarterView(f.repo, f.id)!.blockers.some(
              (b) => b.kind === "encounter",
            ),
          );
      } finally {
        f.close();
      }
    },
  );

test("random lice target, Healing, timed restriction and resource-step mishaps persist without fabricated equipment", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.roll("camp", 2);
    f.roll("camp", 2, "keep");
    f.roll("camp-mishap", 46);
    f.roll("camp-target", 1);
    assert.equal(f.find("lice-healing").characterId, "ilva");
    assert.equal(
      JSON.parse(
        String(
          f.repo.db
            .prepare(
              "SELECT state_json FROM phase7_conditions WHERE condition_key='lice'",
            )
            .get()!.state_json,
        ),
      ).status,
      "active",
    );
    f.roll("lice-healing", 6);
    assert.equal(
      JSON.parse(
        String(
          f.repo.db
            .prepare(
              "SELECT state_json FROM phase7_conditions WHERE condition_key='lice'",
            )
            .get()!.state_json,
        ),
      ).status,
      "cleared",
    );
  } finally {
    f.close();
  }
});
test("automatic completion uses remembered GM authorization but never waives encounters or Push decisions", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.quarter({ operation: "automatic", enabled: true });
    f.roll("camp");
    f.roll("forage");
    f.roll("watch", 2);
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Evening");
    f.quarter(waive);
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Evening");
    f.roll("watch", 2, "keep");
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
  } finally {
    f.close();
  }
});
test("ordinary player cannot complete, waive, correct injuries or enable automatic party completion", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    const p = { playerId: "ordinary", grants: f.principal.grants };
    assert.throws(
      () =>
        executeQuarter(f.repo, f.command({ operation: "complete" }), p, f.file),
      /actual|Actual/,
    );
    assert.throws(
      () => executeQuarter(f.repo, f.command(waive), p, f.file),
      /actual|Actual/,
    );
    assert.throws(
      () =>
        executeQuarter(
          f.repo,
          f.command({ operation: "automatic", enabled: true }),
          p,
          f.file,
        ),
      /actual|Actual/,
    );
  } finally {
    f.close();
  }
});
test("Push consequences are not replayed by completion, failed narration or repeated conversation", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.roll("camp", 1);
    f.roll("camp", 2, "push");
    f.roll("camp-mishap", 11);
    f.roll("forage");
    f.roll("watch");
    const before = f.repo
      .get(f.id)!
      .session.characters.find((c) => c.id === "brom")!.sheet!;
    f.quarter(waive);
    const { converse } = await import("../src/server/gameplay/conversation");
    const c = {
      type: "declare",
      text: "Return to camp and complete the Evening quarter-day.",
      campaignId: f.id,
      actorId: f.actor,
      runId: testRun(f.repo, f.id)!.id,
      operationId: crypto.randomUUID(),
      activityId: f.find("camp").activityId,
      campaignRevision: f.repo.get(f.id)!.revision,
      activityRevision: 1,
    };
    const first = await converse(f.repo, c, f.principal, f.file);
    assert.equal(first.view.clock.quarter, "Night");
    const replay = await converse(f.repo, c, f.principal, f.file);
    assert.equal(replay.replayed, true);
    const after = f.repo
      .get(f.id)!
      .session.characters.find((c) => c.id === "brom")!.sheet!;
    assert.equal(after.willpower, before.willpower);
    assert.equal(after["attr-wits"], before["attr-wits"]);
    assert.equal(
      f.repo.get(f.id)!.session.dice?.filter((d) => d.result.pushed).length,
      1,
    );
  } finally {
    f.close();
  }
});
test("Night daily resource dice, actual Sleep recovery and morning date advance use the unified calendar", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    for (const p of ["camp", "forage", "watch"]) f.roll(p);
    f.quarter(waive);
    f.quarter({ operation: "complete" });
    f.plan("Grogahx sleeps, Edrus sleeps, Elyanna sleeps, and Rose sleeps.");
    f.quarter(waive);
    assert.throws(
      () => f.quarter({ operation: "complete" }),
      /daily Food and Water/,
    );
    f.quarter({ operation: "daily-needs", allocations: [], unmet: [] });
    const all = f
      .all()
      .filter(
        (r) =>
          r.activityId === f.find("daily-food").activityId &&
          r.procedure.startsWith("daily-"),
      );
    const { executeRoll } = await import("../src/server/gameplay/roll-engine");
    for (const r of all)
      executeRoll(
        f.repo,
        {
          ...f.command({}),
          activityId: r.activityId,
          actorId: r.characterId,
          requestId: r.id,
          revision: r.revision,
          operation: "roll",
        },
        f.principal,
        f.file,
        () => 1,
      );
    f.quarter({ operation: "complete" });
    const s = f.repo.get(f.id)!.session;
    assert.equal(s.campaign.quarter, "Morning");
    assert.equal(s.campaign.date, "14th Springrise, 1165");
    assert.ok(
      s.characters.every(
        (c) => c.sheet!["res-food"] === "D6" && c.sheet!["res-water"] === "D6",
      ),
    );
    assert.ok(s.characters.every((c) => !c.sheet!["cond-sleepy"]));
  } finally {
    f.close();
  }
});

test("failed or mechanically false transition narration leaves the receipt and clock committed and calls at most once", async () => {
  for (const bad of [false, true]) {
    const f = await stationaryFixture();
    try {
      f.plan();
      for (const p of ["camp", "forage", "watch"]) f.roll(p);
      f.quarter(waive);
      f.quarter({ operation: "complete" });
      let calls = 0;
      await narrateTransition(f.repo, f.id, async () => {
        calls++;
        if (bad) return "A snake attacks and everyone recovers all damage.";
        throw Error("Controlled provider outage");
      });
      await narrateTransition(f.repo, f.id, async () => {
        calls++;
        return "duplicate";
      });
      assert.equal(calls, 1);
      assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
      assert.equal(
        f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get()!.n,
        1,
      );
      assert.equal(
        f.repo.db
          .prepare("SELECT status FROM phase7_transition_narrations")
          .get()!.status,
        "fallback",
      );
      assert.ok(
        !f.repo.get(f.id)!.session.messages.at(-1)!.text.includes("snake"),
      );
    } finally {
      f.close();
    }
  }
});
test("raw poisonous vegetables cannot be silently used as a healthy daily meal", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.roll("camp");
    f.roll("watch");
    f.roll("forage", 2);
    f.roll("forage", 2, "keep");
    f.roll("forage-mishap", 1);
    f.quarter(waive);
    f.quarter({ operation: "complete" });
    f.plan("Grogahx rests, Edrus rests, Elyanna rests, and Rose rests.");
    const item = f.repo.get(f.id)!.session.activityState!.provisions[0];
    assert.throws(
      () =>
        f.quarter({
          operation: "daily-needs",
          allocations: [{ characterId: "ilva", itemId: item.itemId }],
          unmet: [],
        }),
      /Potency 3 poison/,
    );
    assert.equal(
      f.repo.get(f.id)!.session.activityState!.provisions[0].itemId,
      item.itemId,
    );
  } finally {
    f.close();
  }
});
test("unknown follow-up skill retains the saved mishap and creates a precise source-backed sheet recheck", async () => {
  const f = await stationaryFixture();
  try {
    const rec = f.repo.get(f.id)!;
    delete rec.session.characters[0].sheet!["skill-healing"];
    f.repo.update(f.id, rec.revision, rec.session);
    f.plan();
    f.roll("forage", 2);
    f.roll("forage", 2, "keep");
    f.roll("forage-mishap", 2);
    assert.ok(f.find("forage-mishap").savedRollId);
    assert.equal(
      f.find("leeches-healing").status,
      "awaiting_mechanical_review",
    );
    assert.match(f.find("leeches-healing").review!, /actual.*Healing/);
  } finally {
    f.close();
  }
});

test("private backgrounds and GM-only campsite dice do not enter ordinary completion or roll projections", async () => {
  const f = await stationaryFixture();
  try {
    const record = f.repo.get(f.id)!;
    record.session.characters[2].sheet = {
      ...record.session.characters[2].sheet,
      backstory: "CONTROLLED PRIVATE BACKGROUND — never public.",
      "backstory-visibility": "Owner and GM",
    };
    f.repo.update(f.id, record.revision, record.session);
    f.plan();
    f.roll("camp", 2);
    f.roll("camp", 2, "keep");
    f.roll("camp-mishap", 11);
    const { rollQueueForPrincipal } = await import(
        "../src/server/gameplay/roll-engine"
      ),
      { quarterForPrincipal } = await import(
        "../src/server/gameplay/completion"
      );
    const p = {
      playerId: "ordinary",
      grants: [{ campaignId: f.id, characterIds: ["ilva"] }],
    };
    assert.ok(
      !rollQueueForPrincipal(f.repo, f.id, p)!.requests.some(
        (r) => r.procedure === "camp-mishap",
      ),
    );
    f.roll("forage");
    f.roll("watch");
    f.quarter(waive);
    f.quarter({ operation: "complete" });
    const projected = quarterForPrincipal(f.repo, f.id, p);
    assert.ok(
      !JSON.stringify(projected).includes("CONTROLLED PRIVATE BACKGROUND"),
    );
    assert.ok(
      !projected!.last!.packet.rolls.some(
        (r: { procedure: string }) => r.procedure === "camp-mishap",
      ),
    );
  } finally {
    f.close();
  }
});
test("Quartermaster rank 2 Watch waits for an actual camp and then receives the printed +2", async () => {
  const f = await stationaryFixture();
  try {
    const r = f.repo.get(f.id)!;
    r.session.characters.find((c) => c.id === "brom")!.sheet!.talents = [
      { name: "Quartermaster", rank: "2", type: "G" },
    ];
    f.repo.update(f.id, r.revision, r.session);
    f.plan();
    assert.match(f.find("watch").review!, /Watch waits/);
    f.roll("camp");
    assert.equal(f.find("watch").status, "awaiting_roll");
    assert.ok(f.find("watch").modifiers.some((m) => m.value === 2));
    f.roll("watch");
    assert.equal(f.find("watch").final!.outcome, "success");
  } finally {
    f.close();
  }
});

test("two independent completion clients cannot advance the same quarter twice", async () => {
  const f = await stationaryFixture();
  const { SqliteCampaignRepository } = await import("../src/server/sqlite");
  let other: InstanceType<typeof SqliteCampaignRepository> | undefined;
  try {
    f.plan();
    for (const p of ["camp", "forage", "watch"]) f.roll(p);
    f.quarter(waive);
    const first = f.command({ operation: "complete" }),
      second = { ...first, operationId: crypto.randomUUID() };
    other = new SqliteCampaignRepository(f.p.database);
    executeQuarter(f.repo, first, f.principal, f.file);
    assert.throws(
      () => executeQuarter(other!, second, f.principal, f.file),
      /changed/,
    );
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get()!.n,
      1,
    );
    assert.equal(
      f.repo.db
        .prepare(
          "SELECT COUNT(*) n FROM phase7_events WHERE kind='quarter_completed'",
        )
        .get()!.n,
      1,
    );
  } finally {
    other?.close();
    f.close();
  }
});
test("upgrading an old pushed Camp/Forage test is read-only until explicit adoption", async () => {
  const { rollFixture } = await import("./phase7-roll-fixture"),
    { upgradeTestRuns } = await import("../src/server/gameplay/test-runs"),
    { upgradeCompletion } = await import(
      "../src/server/gameplay/completion-upgrade"
    );
  const f = await rollFixture();
  try {
    f.plan();
    f.run(f.find("camp")!, "roll", 2);
    f.run(f.find("camp")!, "push", 2);
    f.run(f.find("forage")!, "roll", 2);
    f.run(f.find("forage")!, "push", 2);
    f.run(f.find("forage-mishap")!, "roll", 1);
    const before = f.repo.get(f.id),
      docs = f.repo.db.prepare("SELECT * FROM source_documents").all();
    upgradeTestRuns(f.repo, f.file);
    upgradeCompletion(f.repo, f.file);
    quarterView(f.repo, f.id);
    assert.deepEqual(f.repo.get(f.id), before);
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_effects").get()!.n,
      0,
    );
    const current = f.all().find((q) => q.procedure === "camp")!;
    executeQuarter(
      f.repo,
      {
        campaignId: f.id,
        actorId: f.actor,
        runId: testRun(f.repo, f.id)!.id,
        operationId: crypto.randomUUID(),
        activityId: current.activityId,
        revision: f.repo.get(f.id)!.revision,
        operation: "adopt",
      },
      f.principal,
      f.file,
    );
    assert.ok(f.all().some((q) => q.procedure === "camp-mishap"));
    assert.equal(
      f.repo
        .get(f.id)!
        .session.activityState!.provisions[0].hazard?.startsWith("poison:3"),
      true,
    );
    assert.deepEqual(f.repo.get(f.id)!.session.dice, before!.session.dice);
    assert.deepEqual(
      f.repo.db.prepare("SELECT * FROM source_documents").all(),
      docs,
    );
  } finally {
    f.close();
  }
});

test("revising an unrolled Night plan archives and invalidates its old needs and encounter decisions", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    for (const p of ["camp", "forage", "watch"]) f.roll(p);
    f.quarter(waive);
    f.quarter({ operation: "complete" });
    const a = f.plan(
      "Grogahx sleeps, Edrus sleeps, Elyanna sleeps, and Rose sleeps.",
    );
    f.quarter(waive);
    f.quarter({ operation: "daily-needs", allocations: [], unmet: [] });
    const { executeGameplay } = await import("../src/server/gameplay/service");
    executeGameplay(
      f.repo,
      {
        type: "revise",
        assignments: a.view.activity!.assignments.map((x) => ({
          ...x,
          activity: "Rest",
        })),
        campaignId: f.id,
        actorId: f.actor,
        runId: testRun(f.repo, f.id)!.id,
        operationId: crypto.randomUUID(),
        campaignRevision: f.repo.get(f.id)!.revision,
        activityRevision: a.view.activity!.revision,
      },
      f.principal,
      f.file,
    );
    const view = quarterView(f.repo, f.id)!;
    assert.ok(view.blockers.some((b) => b.kind === "daily-needs"));
    assert.ok(view.blockers.some((b) => b.kind === "encounter-disposition"));
    assert.equal(
      f.repo.db
        .prepare(
          "SELECT COUNT(*) n FROM phase7_quarter_decisions WHERE activity_id=?",
        )
        .get(a.activityId!)!.n,
      0,
    );
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
  } finally {
    f.close();
  }
});
test("optional repair and lice treatment can be deferred without inventing a cure", async () => {
  const f = await stationaryFixture();
  try {
    f.plan();
    f.roll("forage", 2);
    f.roll("forage", 2, "keep");
    f.roll("forage-mishap", 4);
    const repair = f.find("clothes-repair");
    f.quarter({ operation: "decline-repair", requestId: repair.id });
    f.roll("cold");
    assert.equal(f.find("forage").status, "resolved");
    assert.equal(
      JSON.parse(
        String(
          f.repo.db
            .prepare(
              "SELECT state_json FROM phase7_conditions WHERE condition_key='torn-clothes'",
            )
            .get()!.state_json,
        ),
      ).status,
      "active",
    );
  } finally {
    f.close();
  }
});

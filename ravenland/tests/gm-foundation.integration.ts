import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { sharedFixture } from "./shared-play-fixture";
import { backupCampaign } from "../scripts/phase7-backup";
import { adoptGMFoundation } from "../scripts/phase7-gm-foundation";
import {
  gmEnabled,
  gmTurnView,
  orderedTurn,
  recoverExpiredTurns,
} from "../src/server/gameplay/gm-turns";
import { sharedConverse } from "../src/server/gameplay/shared-play";
async function fixture() {
  const f = await sharedFixture();
  await backupCampaign({
    database: f.p.database,
    output: join(f.root, "gm-backup"),
    assets: { profile: f.p.root },
    quiesced: true,
  });
  const before = f.repo.get(f.id);
  adoptGMFoundation(f.p.root, join(f.root, "gm-backup"));
  assert.deepEqual(f.repo.get(f.id), before);
  return f;
}
function envelope(f: any) {
  return {
    campaignId: f.id,
    actorId: f.actor,
    runId: f.command().runId,
    operationId: randomUUID(),
  };
}
test("foundation requires a verified backup and leaves campaign state untouched", async () => {
  const f = await sharedFixture();
  try {
    assert.equal(gmEnabled(f.repo, f.id), false);
    assert.throws(() => adoptGMFoundation(f.p.root, join(f.root, "missing")));
    assert.equal(gmEnabled(f.repo, f.id), false);
  } finally {
    f.close();
  }
});
test("concurrent messages serialize, replay once, and bind IDs to authenticated identity", async () => {
  const f = await fixture();
  try {
    const c = envelope(f),
      d = envelope(f),
      seen: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let started!: () => void;
    const ready = new Promise<void>((r) => (started = r));
    const first = orderedTurn(
      f.repo,
      c,
      f.principal,
      "chat",
      { text: "First question" },
      async () => {
        seen.push("first");
        started();
        await gate;
        seen.push("first done");
        return { text: "first answer" };
      },
      f.file,
    );
    await ready;
    const second = orderedTurn(
      f.repo,
      d,
      f.principal,
      "chat",
      { text: "Second question" },
      async () => {
        seen.push("second");
        return { text: "second answer" };
      },
      f.file,
    );
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(seen, ["first"]);
    release();
    await Promise.all([first, second]);
    assert.deepEqual(seen, ["first", "first done", "second"]);
    const replay = await orderedTurn<{ text: string }>(
      f.repo,
      c,
      f.principal,
      "chat",
      { text: "First question" },
      async () => {
        throw Error("replayed provider");
      },
      f.file,
    );
    assert.equal(replay.text, "first answer");
    await assert.rejects(() =>
      orderedTurn(
        f.repo,
        c,
        { ...f.principal, playerId: "another-player" },
        "chat",
        { text: "First question" },
        async () => ({ text: "bad" }),
        f.file,
      ),
    );
    assert.equal(
      f.repo.get(f.id)!.session.messages.filter((m) => m.id === c.operationId)
        .length,
      1,
    );
    assert.equal(gmTurnView(f.repo, f.id)!.length, 2);
  } finally {
    f.close();
  }
});
test("conversation includes recent history and current public sheets without private injury or notes", async () => {
  const f = await fixture();
  try {
    const record = f.repo.get(f.id)!;
    record.session.characters[0].sheet!.gear = [
      { item: "Rope", quantity: "1", weight: "1", notes: "SECRET GEAR NOTE" },
    ];
    f.repo.update(f.id, record.revision, record.session);
    let context: any;
    const c = {
      ...envelope(f),
      text: "Describe the forest around our camp. Elyanna listens carefully for movement in the darkness.",
      campaignRevision: f.repo.get(f.id)!.revision,
    };
    const before = f.repo.get(f.id)!.session.campaign;
    const reply = await sharedConverse(
      f.repo,
      c,
      f.principal,
      f.file,
      async (packet) => {
        context = packet;
        return { text: "A branch cracks in the darkness." };
      },
    );
    assert.equal(reply.text, "A branch cracks in the darkness.");
    assert.equal(context.conversation.at(-1).characterId, f.actor);
    assert.equal(context.conversation.at(-1).playerId, f.principal.playerId);
    assert.ok(context.party[0].kin);
    assert.equal(JSON.stringify(context).includes("SECRET GEAR NOTE"), false);
    assert.deepEqual(f.repo.get(f.id)!.session.campaign, before);
    assert.equal(
      f.repo.get(f.id)!.session.messages.filter((m) => m.id === c.operationId)
        .length,
      1,
    );
  } finally {
    f.close();
  }
});
test("expired processing response is interrupted without repeating provider work; reads are pure", async () => {
  const f = await fixture();
  try {
    const c = envelope(f);
    await orderedTurn(
      f.repo,
      c,
      f.principal,
      "batch",
      {},
      async () => ({ text: "saved" }),
      f.file,
    );
    f.repo.db
      .prepare(
        "UPDATE phase7_gm_turns SET status='processing',result_json=NULL,lease_until=0 WHERE id=?",
      )
      .run(c.operationId);
    assert.equal(gmTurnView(f.repo, f.id)![0].status, "interrupted");
    assert.equal(
      f.repo.db
        .prepare("SELECT status FROM phase7_gm_turns WHERE id=?")
        .get(c.operationId)!.status,
      "processing",
    );
    recoverExpiredTurns(f.repo, f.id);
    const result = await orderedTurn<{ text: string }>(
      f.repo,
      c,
      f.principal,
      "batch",
      {},
      async () => {
        throw Error("must not retry");
      },
      f.file,
    );
    assert.match(result.text, /interrupted/);
    assert.equal(gmTurnView(f.repo, f.id)![0].status, "interrupted");
  } finally {
    f.close();
  }
});

test("a queued conversation reads the preceding GM reply and rejects a changed scene before another provider call", async () => {
  const f = await fixture();
  try {
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((r) => (release = r)),
      ready = new Promise<void>((r) => (started = r));
    const first = {
      ...envelope(f),
      text: "What sounds surround us?",
      campaignRevision: f.repo.get(f.id)!.revision,
    };
    const second = {
      ...envelope(f),
      text: "Can you describe those sounds more closely?",
      campaignRevision: first.campaignRevision,
    };
    const a = sharedConverse(f.repo, first, f.principal, f.file, async () => {
      started();
      await gate;
      return { text: "Branches scrape above the fire." };
    });
    await ready;
    let context: any;
    const b = sharedConverse(f.repo, second, f.principal, f.file, async (c) => {
      context = c;
      return { text: "Leaves rattle against the branches." };
    });
    release();
    await Promise.all([a, b]);
    assert.ok(
      context.conversation.some(
        (m: any) => m.text === "Branches scrape above the fire.",
      ),
    );
    assert.equal(
      f.repo
        .get(f.id)!
        .session.messages.filter((m) => m.role === "gm")
        .slice(-2)
        .map((m) => m.text)
        .join("|"),
      "Branches scrape above the fire.|Leaves rattle against the branches.",
    );
    const c = envelope(f);
    let began!: () => void, finish!: () => void;
    const ready2 = new Promise<void>((r) => (began = r)),
      gate2 = new Promise<void>((r) => (finish = r));
    const pending = sharedConverse(
      f.repo,
      {
        ...c,
        text: "What lies near the path?",
        campaignRevision: f.repo.get(f.id)!.revision,
      },
      f.principal,
      f.file,
      async () => {
        began();
        await gate2;
        return { text: "STALE SCENE SHOULD NOT APPEAR" };
      },
    );
    await ready2;
    f.repo.db.exec("BEGIN IMMEDIATE");
    const s = f.repo.get(f.id)!.session;
    s.campaign.hex = "V10";
    const { writeStationarySession } = await import(
      "../src/server/gameplay/completion"
    );
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    finish();
    await assert.rejects(() => pending, /scene changed/);
    assert.equal(
      f.repo
        .get(f.id)!
        .session.messages.some(
          (m) => m.text === "STALE SCENE SHOULD NOT APPEAR",
        ),
      false,
    );
  } finally {
    f.close();
  }
});

test("committed quarter narration shares the response lane and cannot replay a transition", async () => {
  const f = await fixture();
  try {
    f.plan();
    for (const procedure of ["camp", "forage", "watch"]) f.roll(procedure);
    f.quarter({ operation: "complete" });
    const { narrateTransition } = await import(
      "../src/server/gameplay/transition-narration"
    );
    let calls = 0,
      release!: () => void,
      started!: () => void;
    const gate = new Promise<void>((r) => (release = r)),
      ready = new Promise<void>((r) => (started = r));
    const transition = narrateTransition(
      f.repo,
      f.id,
      async (packet) => {
        assert.ok((packet as any).conversation);
        assert.equal((packet as any).clock.quarter, "Night");
        assert.equal((packet as any).transition.committed, true);
        calls++;
        started();
        await gate;
        return "The last light fades beyond the camp.";
      },
      f.file,
    );
    await ready;
    const chat = sharedConverse(
      f.repo,
      {
        ...envelope(f),
        text: "What can we see from camp?",
        campaignRevision: f.repo.get(f.id)!.revision,
      },
      f.principal,
      f.file,
      async () => {
        calls++;
        return { text: "The branches frame the darkening sky." };
      },
    );
    assert.equal(calls, 1);
    release();
    await Promise.all([transition, chat]);
    await narrateTransition(
      f.repo,
      f.id,
      async () => {
        throw Error("must not repeat");
      },
      f.file,
    );
    assert.equal(calls, 2);
    f.repo.db.exec("BEGIN IMMEDIATE");
    const later = f.repo.get(f.id)!.session;
    later.campaign.quarter = "Morning";
    const { writeStationarySession } = await import(
      "../src/server/gameplay/completion"
    );
    writeStationarySession(f.repo, f.id, later);
    f.repo.db
      .prepare("UPDATE phase7_transition_narrations SET status='pending'")
      .run();
    f.repo.db.exec("COMMIT");
    await narrateTransition(
      f.repo,
      f.id,
      async () => {
        calls++;
        return "stale";
      },
      f.file,
    );
    assert.equal(calls, 2);
    assert.equal(
      f.repo.db
        .prepare("SELECT status FROM phase7_transition_narrations")
        .get()!.status,
      "fallback",
    );
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Morning");
    assert.equal(
      f.repo.db.prepare("SELECT COUNT(*) n FROM phase7_completions").get()!.n,
      1,
    );
    assert.deepEqual(
      f.repo.db
        .prepare("SELECT kind,status FROM phase7_gm_turns ORDER BY sequence")
        .all()
        .map((r) => [r.kind, r.status]),
      [
        ["transition", "complete"],
        ["chat", "complete"],
      ],
    );
  } finally {
    f.close();
  }
});

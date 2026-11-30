import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { knowledgeFixture } from "./campaign-knowledge-fixture";
import { sharedFixture } from "./shared-play-fixture";
import { adoptGMFoundation } from "../scripts/phase7-gm-foundation";
import { adoptCampaignKnowledge } from "../scripts/phase7-campaign-knowledge";
import {
  sharedConverse,
  gmContext,
  sharedView,
} from "../src/server/gameplay/shared-play";
import {
  knowledgeView,
  executeKnowledge,
  knowledgeContext,
  publicJournal,
  captureKnowledge,
  knowledgeEnabled,
} from "../src/server/gameplay/knowledge";
import { SqliteCampaignRepository } from "../src/server/sqlite";
import { SqliteMemoryRepository } from "../src/server/ai/memory";
function message(f: any, text: string) {
  return {
    ...f.command(),
    type: "declare",
    text,
    campaignRevision: f.repo.get(f.id)!.revision,
    activityRevision: null,
  };
}
function command(f: any, extra: object) {
  return {
    campaignId: f.id,
    actorId: f.actor,
    runId: f.command().runId,
    operationId: randomUUID(),
    ...extra,
  };
}
function mechanics(f: any) {
  const { messages, journal, ...s } = f.repo.get(f.id)!.session;
  void messages;
  void journal;
  return s;
}
const story =
  "The party meets Tovin near Dunscar. Tovin claims he saw the missing caravan go north. Rose suspects he is lying. The party finds a brass caravan seal beside the ruined tower.";
const proposal = (title: string, summary: string, kind = "fact") => ({
  title,
  summary,
  category: "NPC",
  knowledgeKind: kind,
  importance: 4,
  characterIds: [],
  npcIds: ["Tovin"],
  significance: "clue",
  evidence: {
    source: "reply",
    excerpt: "Tovin claims he saw the missing caravan go north.",
  },
});
const payload = () => ({
  memories: [
    proposal(
      "Tovin and the caravan",
      "Tovin claims he saw the missing caravan go north.",
    ),
    proposal("Rose suspects Tovin", "Rose suspects Tovin is lying.", "belief"),
    {
      ...proposal(
        "Brass caravan seal",
        "The party found a brass caravan seal beside the ruined tower.",
        "fact",
      ),
      category: "Discovery",
    },
  ],
  journal: {
    title: "Tovin near Dunscar",
    text: story,
    visibility: "Party Known",
    npcIds: ["Tovin"],
    decisions: [],
    discoveries: ["Brass caravan seal"],
    objectives: ["Find the caravan"],
    significance: "clue",
    evidence: {
      source: "reply",
      excerpt: "The party finds a brass caravan seal beside the ruined tower.",
    },
  },
  situation: {
    scene: "Near Dunscar, the merchant Tovin has made an unverified claim.",
    objective: "Find the missing caravan",
    npcs: ["Tovin"],
    threats: [],
    decisions: ["Whether to trust Tovin"],
    discoveries: ["Brass caravan seal"],
  },
});
async function narrate(
  f: any,
  text = "We speak to the merchant near Dunscar.",
  knowledge: any = payload(),
) {
  const c = message(f, text);
  const result = await sharedConverse(
    f.repo,
    c,
    f.principal,
    f.file,
    async () => ({ text: story, knowledge }),
  );
  return { c, result };
}
const ordinary = (f: any) => ({
  playerId: "player-rose",
  grants: [{ campaignId: f.id, characterIds: [f.actor] }],
});
test("explicit knowledge adoption needs a verified backup, preserves all session data and is idempotent", async () => {
  const f = await sharedFixture();
  try {
    adoptGMFoundation(f.p.root, join(f.root, "backup"));
    const before = f.repo.get(f.id);
    assert.throws(() =>
      adoptCampaignKnowledge(f.p.root, join(f.root, "missing")),
    );
    assert.equal(knowledgeEnabled(f.repo, f.id), false);
    adoptCampaignKnowledge(f.p.root, join(f.root, "backup"));
    assert.deepEqual(f.repo.get(f.id), before);
    adoptCampaignKnowledge(f.p.root, join(f.root, "backup"));
    assert.equal(
      f.repo.db
        .prepare("SELECT COUNT(*) n FROM phase7_knowledge_settings")
        .get()!.n,
      1,
    );
    assert.equal(
      f.repo.db
        .prepare("SELECT COUNT(*) n FROM phase7_knowledge_captures")
        .get()!.n,
      0,
    );
  } finally {
    f.close();
  }
});
test("one narrative call quietly captures typed proposals, evidence-backed Journal and a situation without mechanical changes or duplicates", async () => {
  const f = await knowledgeFixture();
  try {
    const before = mechanics(f);
    let calls = 0;
    const c = message(f, "Describe the merchant near Dunscar.");
    const invoke = () =>
      sharedConverse(f.repo, c, f.principal, f.file, async () => {
        calls++;
        return { text: story, knowledge: payload() as any };
      });
    await invoke();
    await invoke();
    assert.equal(calls, 1);
    assert.deepEqual(mechanics(f), before);
    const view = knowledgeView(f.repo, f.id, f.actor, f.principal, f.file)!;
    assert.equal(view.memories.length, 3);
    assert.ok(view.memories.every((m) => m.status === "proposed"));
    assert.equal(
      view.memories.find((m) => m.title === "Tovin and the caravan")!
        .knowledgeKind,
      "claim",
    );
    assert.equal(
      view.memories.find((m) => m.title === "Rose suspects Tovin")!
        .knowledgeKind,
      "belief",
    );
    assert.equal(view.journal.filter((j) => j.knowledge).length, 1);
    const entry = view.journal.find((j) => j.knowledge)!;
    assert.equal(entry.knowledge!.review, "unreviewed");
    assert.ok(
      f.repo
        .get(f.id)!
        .session.messages.some(
          (m) => m.id === entry.knowledge!.sourceMessageIds[0],
        ),
    );
    assert.equal(view.situation.scene.includes("Tovin"), true);
    assert.equal(
      f.repo.db
        .prepare("SELECT COUNT(*) n FROM phase7_knowledge_captures")
        .get()!.n,
      1,
    );
  } finally {
    f.close();
  }
});
test("approved claims, beliefs and clues are retrieved after unrelated history and SQLite reopening; secrets never enter group context", async () => {
  const f = await knowledgeFixture();
  try {
    await narrate(f);
    let view = knowledgeView(f.repo, f.id, f.actor, f.principal, f.file)!;
    for (const m of view.memories)
      executeKnowledge(
        f.repo,
        command(f, {
          operation: "memory-review",
          id: m.id,
          revision: m.revision,
          action: "approve",
          reason:
            "Table GM confirms this record and its epistemic classification.",
        }),
        f.principal,
        f.file,
      );
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "memory-create",
        content: {
          category: "Secret",
          title: "Tovin involvement",
          summary: "HIDDEN-INVOLVEMENT: Tovin works for the bandits.",
          knowledgeKind: "secret",
          visibility: "GM Only",
          importance: 5,
          storyState: "active",
          characterIds: [],
          npcIds: ["Tovin"],
          hexIds: [],
          faction: "",
          quest: "",
        },
        reason: "Secret established privately by the Table GM.",
      }),
      f.principal,
      f.file,
    );
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "journal-save",
        title: "GM secret",
        text: "HIDDEN-JOURNAL: the merchant serves the bandit chief.",
        visibility: "GM Only",
        action: "save",
        reason: "Keep the unrevealed involvement private.",
      }),
      f.principal,
      f.file,
    );
    for (let i = 0; i < 32; i++)
      await sharedConverse(
        f.repo,
        message(f, "What do we notice about ordinary stones " + i + "?"),
        f.principal,
        f.file,
        async () => ({ text: "The stones remain ordinary." }),
      );
    const reopened = new SqliteCampaignRepository(f.p.database, {
      readOnly: true,
    });
    try {
      const state = sharedView(reopened, f.id, f.actor, f.principal)!;
      const context: any = gmContext(
        reopened,
        f.id,
        state,
        "What do we remember about Tovin and the missing caravan?",
      );
      const raw = JSON.stringify(context);
      assert.match(raw, /Tovin claims/);
      assert.match(raw, /belief/);
      assert.match(raw, /brass caravan seal/i);
      assert.equal(raw.includes("HIDDEN-"), false);
      assert.equal(
        context.conversation.some((m: any) => m.text === story),
        false,
      );
      assert.ok(
        context.journal.some((j: any) => j.title === "Tovin near Dunscar"),
      );
    } finally {
      reopened.close();
    }
    const player = knowledgeView(f.repo, f.id, f.actor, ordinary(f), f.file)!;
    assert.equal(JSON.stringify(player).includes("HIDDEN-"), false);
    assert.deepEqual(player.audit, []);
    assert.deepEqual(player.memoryHistory, []);
    assert.equal(
      publicJournal(f.repo.get(f.id)!.session).some(
        (j) => j.title === "GM secret",
      ),
      false,
    );
  } finally {
    f.close();
  }
});
test("a passing fox updates only the current situation and immediate conversation, not permanent canon or Journal", async () => {
  const f = await knowledgeFixture();
  try {
    await sharedConverse(
      f.repo,
      message(f, "Describe the forest."),
      f.principal,
      f.file,
      async () => ({
        text: "A fox darts through the forest and disappears.",
        knowledge: {
          memories: [],
          situation: {
            scene: "A fox has just passed the camp.",
            objective: "Keep watch",
            npcs: [],
            threats: [],
            decisions: [],
            discoveries: [],
          },
        },
      }),
    );
    const v = knowledgeView(f.repo, f.id, f.actor, f.principal, f.file)!;
    assert.equal(v.memories.length, 0);
    assert.equal(v.journal.filter((j) => j.knowledge).length, 0);
    assert.match(v.situation.scene, /fox/);
    assert.ok(
      (
        gmContext(
          f.repo,
          f.id,
          sharedView(f.repo, f.id, f.actor, f.principal)!,
          "fox",
        ) as any
      ).conversation.some((m: any) => m.text.includes("fox")),
    );
  } finally {
    f.close();
  }
});
test("GM corrections use revisions/history; rejected facts and superseded summaries do not silently become current canon", async () => {
  const f = await knowledgeFixture();
  try {
    await narrate(f);
    const store = new SqliteMemoryRepository(f.repo),
      m = store
        .list(f.id, true)
        .find((m) => m.title === "Tovin and the caravan")!;
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "memory-review",
        id: m.id,
        revision: m.revision,
        action: "approve",
        reason: "Confirm the recorded claim.",
      }),
      f.principal,
      f.file,
    );
    const current = store.get(f.id, m.id, true)!;
    const {
      id,
      campaignId,
      day,
      quarter,
      source,
      provenance,
      canonWarnings,
      status,
      locked,
      revision,
      targetMemoryId,
      createdAt,
      updatedAt,
      ...content
    } = current;
    void id;
    void campaignId;
    void day;
    void quarter;
    void source;
    void provenance;
    void canonWarnings;
    void status;
    void locked;
    void revision;
    void targetMemoryId;
    void createdAt;
    void updatedAt;
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "memory-review",
        id: m.id,
        revision: current.revision,
        action: "edit",
        reason: "New evidence establishes the merchant meant west.",
        content: {
          ...content,
          summary:
            "Tovin corrected his claim: he saw the caravan west of Dunscar.",
          knowledgeKind: "claim",
        },
      }),
      f.principal,
      f.file,
    );
    assert.throws(
      () =>
        executeKnowledge(
          f.repo,
          command(f, {
            operation: "memory-review",
            id: m.id,
            revision: current.revision,
            action: "archive",
            reason: "Stale operation must fail.",
          }),
          f.principal,
          f.file,
        ),
      /changed/,
    );
    assert.ok(
      store
        .history(f.id, m.id)
        .some((h) => h.snapshot.summary.includes("north")),
    );
    const retrieved = store
      .retrieve(f.id, "Tovin caravan", "V09")
      .find((x) => x.id === m.id)!;
    assert.match(retrieved.summary, /west/);
    assert.equal(retrieved.status, "corrected");
    const rejected = store
      .list(f.id, true)
      .find((m) => m.title === "Rose suspects Tovin")!;
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "memory-review",
        id: rejected.id,
        revision: rejected.revision,
        action: "reject",
        reason: "Reject this proposed interpretation.",
      }),
      f.principal,
      f.file,
    );
    const negative: any = knowledgeContext(f.repo, f.id, "Rose suspects Tovin");
    assert.equal(
      negative.pendingMemories.some((m: any) => m.id === rejected.id),
      false,
    );
    assert.ok(
      negative.rejectedKnowledge.some((m: any) => m.id === rejected.id),
    );
  } finally {
    f.close();
  }
});
test("manual Journal additions/corrections/archive/restore are audited, idempotent and GM-only", async () => {
  const f = await knowledgeFixture();
  try {
    const c = command(f, {
      operation: "journal-save",
      title: "Promise to Yawim",
      text: "The party promises Yawim to return the missing seal.",
      visibility: "Party Known",
      action: "save",
      reason: "The players explicitly made this promise.",
    });
    assert.throws(
      () => executeKnowledge(f.repo, c, ordinary(f), f.file),
      /Table GM/,
    );
    const a: any = executeKnowledge(f.repo, c, f.principal, f.file);
    executeKnowledge(f.repo, c, f.principal, f.file);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.id === a.id).length,
      1,
    );
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "journal-save",
        id: a.id,
        revision: a.knowledge.revision,
        title: a.title,
        text: "The party promises Yawim to return the brass seal.",
        visibility: "Party Known",
        action: "save",
        reason: "Clarify which seal was promised.",
      }),
      f.principal,
      f.file,
    );
    const audit = f.repo.db
      .prepare(
        "SELECT * FROM phase7_knowledge_audit WHERE entry_id=? AND before_json IS NOT NULL ORDER BY rowid DESC LIMIT 1",
      )
      .get(a.id)!;
    const entry = f.repo.get(f.id)!.session.journal.find((j) => j.id === a.id)!;
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "journal-restore",
        id: a.id,
        revision: entry.knowledge!.revision,
        auditId: audit.id,
        reason: "Restore the original promise account.",
      }),
      f.principal,
      f.file,
    );
    assert.equal(
      f.repo.get(f.id)!.session.journal.find((j) => j.id === a.id)!.text,
      a.text,
    );
    assert.equal(
      f.repo.db
        .prepare(
          "SELECT COUNT(*) n FROM phase7_knowledge_audit WHERE entry_id=?",
        )
        .get(a.id)!.n,
      3,
    );
  } finally {
    f.close();
  }
});
test("unsupported evidence is ignored; a capture transaction rollback cannot leave half a Journal or canon proposal", async () => {
  const f = await knowledgeFixture();
  try {
    const bad = payload();
    bad.journal.evidence.excerpt = "This sentence was never spoken.";
    for (const m of bad.memories)
      m.evidence.excerpt = "This sentence was never spoken.";
    await narrate(f, "Describe the merchant.", bad);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge).length,
      0,
    );
    assert.equal(new SqliteMemoryRepository(f.repo).list(f.id, true).length, 0);
    const c = await narrate(f);
    const source = f.repo.get(f.id)!.session.messages.at(-1)!.id;
    const before = f.repo.db
      .prepare("SELECT COUNT(*) n FROM phase7_knowledge_captures")
      .get()!.n;
    f.repo.db.exec("BEGIN IMMEDIATE");
    captureKnowledge(
      f.repo,
      f.id,
      f.command().runId,
      randomUUID(),
      source,
      payload(),
    );
    f.repo.db.exec("ROLLBACK");
    assert.equal(
      f.repo.db
        .prepare("SELECT COUNT(*) n FROM phase7_knowledge_captures")
        .get()!.n,
      before,
    );
    assert.ok(c.result.text);
  } finally {
    f.close();
  }
});

test("near-simultaneous messages share one ordered capture lane and do not create conflicting duplicate memories", async () => {
  const f = await knowledgeFixture();
  try {
    let begin!: () => void, release!: () => void;
    const ready = new Promise<void>((r) => (begin = r)),
      gate = new Promise<void>((r) => (release = r));
    const a = sharedConverse(
      f.repo,
      message(f, "Describe the merchant."),
      f.principal,
      f.file,
      async () => {
        begin();
        await gate;
        return { text: story, knowledge: payload() as any };
      },
    );
    await ready;
    const b = sharedConverse(
      f.repo,
      message(f, "What does the merchant tell the others?"),
      f.principal,
      f.file,
      async () => ({ text: story, knowledge: payload() as any }),
    );
    release();
    await Promise.all([a, b]);
    assert.equal(new SqliteMemoryRepository(f.repo).list(f.id, true).length, 3);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge).length,
      1,
    );
    assert.equal(
      f.repo.db
        .prepare("SELECT COUNT(*) n FROM phase7_knowledge_captures")
        .get()!.n,
      2,
    );
  } finally {
    f.close();
  }
});
test("restoring a rejected proposal requires explicit GM action and returns it to review, while canonical restores retain history", async () => {
  const f = await knowledgeFixture();
  try {
    await narrate(f);
    const store = new SqliteMemoryRepository(f.repo),
      m = store.list(f.id, true)[0];
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "memory-review",
        id: m.id,
        revision: m.revision,
        action: "reject",
        reason: "Reject an unconfirmed interpretation.",
      }),
      f.principal,
      f.file,
    );
    const rejected = store.get(f.id, m.id, true)!;
    executeKnowledge(
      f.repo,
      command(f, {
        operation: "memory-review",
        id: m.id,
        revision: rejected.revision,
        action: "restore",
        reason: "Reopen this evidence for a fresh review.",
      }),
      f.principal,
      f.file,
    );
    const restored = store.get(f.id, m.id, true)!;
    assert.equal(restored.status, "proposed");
    assert.ok(restored.revision > rejected.revision);
    assert.equal(
      store.retrieve(f.id, "merchant", "V09").some((x) => x.id === m.id),
      false,
    );
  } finally {
    f.close();
  }
});
test("an optional capture database failure retains the successful narrative, reports a quiet GM warning and never replays on retry", async () => {
  const f = await knowledgeFixture();
  try {
    f.repo.db.exec(
      "CREATE TEMP TRIGGER fail_optional_capture BEFORE INSERT ON phase7_knowledge_captures BEGIN SELECT RAISE(ABORT,'controlled capture failure'); END;",
    );
    const before = mechanics(f),
      c = message(f, "Describe the merchant.");
    let calls = 0;
    const invoke = () =>
      sharedConverse(f.repo, c, f.principal, f.file, async () => {
        calls++;
        return { text: story, knowledge: payload() as any };
      });
    await invoke();
    assert.equal(f.repo.get(f.id)!.session.messages.at(-1)!.text, story);
    assert.deepEqual(mechanics(f), before);
    assert.equal(new SqliteMemoryRepository(f.repo).list(f.id, true).length, 0);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge).length,
      0,
    );
    assert.equal(
      knowledgeView(f.repo, f.id, f.actor, f.principal, f.file)!
        .captureWarnings[0].status,
      "failed",
    );
    f.repo.db.exec("DROP TRIGGER fail_optional_capture");
    await invoke();
    assert.equal(calls, 1);
    assert.equal(new SqliteMemoryRepository(f.repo).list(f.id, true).length, 0);
  } finally {
    f.close();
  }
});
test("an older Journal location retrieves its associated current canon even behind a hundred unrelated important facts", async () => {
  const f = await knowledgeFixture();
  try {
    await narrate(f);
    const store = new SqliteMemoryRepository(f.repo);
    for (const m of store.list(f.id, true))
      executeKnowledge(
        f.repo,
        command(f, {
          operation: "memory-review",
          id: m.id,
          revision: m.revision,
          action: "approve",
          reason: "Confirm this typed source record.",
        }),
        f.principal,
        f.file,
      );
    f.repo.db.exec("BEGIN IMMEDIATE");
    for (let i = 0; i < 110; i++) {
      const m = store.propose(
        f.id,
        {
          category: "Location",
          title: "Distant cairn " + i,
          summary: "An unrelated distant cairn is established.",
          knowledgeKind: "fact",
          characterIds: [],
          npcIds: [],
          hexIds: [],
          faction: "",
          quest: "",
          visibility: "Party Known",
          importance: 5,
          storyState: "active",
        },
        null,
      )!;
      store.review(
        f.id,
        m.id,
        m.revision,
        "approve",
        "Fixture established location.",
      );
    }
    f.repo.db.exec("COMMIT");
    const ctx: any = knowledgeContext(
      f.repo,
      f.id,
      "Who was the merchant near Dunscar?",
    );
    assert.ok(
      ctx.memories.some((m: any) => m.title === "Tovin and the caravan"),
    );
    assert.ok(ctx.memories.some((m: any) => m.knowledgeKind === "belief"));
    assert.ok(ctx.journal.some((j: any) => j.title === "Tovin near Dunscar"));
  } finally {
    f.close();
  }
});

test("a persisted scene summary survives reopening but cannot override a later authoritative weather or location correction", async () => {
  const f = await knowledgeFixture();
  try {
    await narrate(f);
    assert.match(
      (knowledgeContext(f.repo, f.id, "") as any).currentSituation.scene,
      /Tovin/,
    );
    const reopened = new SqliteCampaignRepository(f.p.database);
    try {
      assert.match(
        (knowledgeContext(reopened, f.id, "") as any).currentSituation.scene,
        /Tovin/,
      );
    } finally {
      reopened.close();
    }
    const record = f.repo.get(f.id)!;
    const s = structuredClone(record.session);
    s.campaign.weather = "Corrected weather: clear skies";
    s.campaign.location = "Corrected campsite";
    const { writeStationarySession } = await import(
      "../src/server/gameplay/completion"
    );
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    const current = (knowledgeContext(f.repo, f.id, "") as any)
      .currentSituation;
    assert.equal(current.scene, "No current narrative summary established.");
    assert.equal(current.weather, s.campaign.weather);
    assert.equal(current.location, s.campaign.location);
    assert.equal(f.repo.get(f.id)!.session.messages.at(-1)!.text, story);
  } finally {
    f.close();
  }
});

test("an interrupted metadata migration rolls back all new tables and can be retried against the same stopped backup", async () => {
  const f = await sharedFixture();
  try {
    adoptGMFoundation(f.p.root, join(f.root, "backup"));
    const before = f.repo.get(f.id);
    f.repo.db.exec(
      "CREATE TRIGGER interrupt_knowledge_migration BEFORE INSERT ON phase7_schema_migrations WHEN NEW.version='007_campaign_knowledge' BEGIN SELECT RAISE(ABORT,'controlled migration interruption'); END;",
    );
    assert.throws(
      () => adoptCampaignKnowledge(f.p.root, join(f.root, "backup")),
      /controlled migration interruption/,
    );
    assert.equal(knowledgeEnabled(f.repo, f.id), false);
    assert.equal(
      f.repo.db
        .prepare(
          "SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'phase7_knowledge_%' OR name='phase7_situations'",
        )
        .get()!.n,
      0,
    );
    assert.deepEqual(f.repo.get(f.id), before);
    f.repo.db.exec("DROP TRIGGER interrupt_knowledge_migration");
    adoptCampaignKnowledge(f.p.root, join(f.root, "backup"));
    assert.equal(knowledgeEnabled(f.repo, f.id), true);
    assert.deepEqual(f.repo.get(f.id), before);
  } finally {
    f.close();
  }
});

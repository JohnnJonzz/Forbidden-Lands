import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chronicleFixture } from "./daily-chronicle-fixture";
import {
  executeChronicle,
  chronicleView,
  chronicleSources,
} from "../src/server/gameplay/chronicle";
import { writeStationarySession } from "../src/server/gameplay/completion";
import { digest } from "../src/server/gameplay/roll-store";
const summary =
  "In the Evening the companions struggled to establish a campsite among tangled roots and foraged for food. Night brought Elyanna’s watch, a passing fox and quiet work carving leaf motifs into a walking stick. Rose’s suspicion remained unresolved. The record establishes no magical property, inventory grant or completed Night.";
function cmd(f: any, operation: string, extra: object = {}) {
  return {
    campaignId: f.id,
    actorId: f.actor,
    runId: f.command().runId,
    operationId: randomUUID(),
    date: f.date,
    revision: chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file)
      .state.revision,
    operation,
    ...extra,
  };
}
test("Generate retrieves saved events, returns a controlled AI draft, and Save publishes that exact generated text without manual editor input", async () => {
  const f = await chronicleFixture();
  try {
    let calls = 0;
    const before = structuredClone(f.repo.get(f.id)!.session.characters);
    const c = cmd(f, "generate");
    assert.equal("text" in c, false);
    await executeChronicle(
      f.repo,
      c,
      f.principal,
      f.file,
      async (context: any) => {
        calls++;
        assert.equal(context.selectedDate, f.date);
        assert.ok(
          context.eventsByQuarter.some((q: any) => q.quarter === "Evening"),
        );
        assert.ok(
          context.eventsByQuarter.some((q: any) => q.quarter === "Night"),
        );
        assert.match(JSON.stringify(context), /leaf motifs/);
        return { text: summary };
      },
    );
    const v = chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file);
    assert.equal(v.state.draft!.text, summary);
    assert.equal(v.state.draftSource!.origin, "controlled-provider");
    assert.equal(v.state.draftSource!.edited, false);
    assert.equal(v.state.draftSource!.generatedTextHash, digest(summary));
    await executeChronicle(f.repo, cmd(f, "save"), f.principal, f.file);
    const saved = chronicleView(
      f.repo,
      f.id,
      f.actor,
      f.principal,
      f.date,
      f.file,
    ).saved!;
    assert.equal(saved.text, summary);
    assert.equal(
      saved.knowledge!.chronicleSource!.origin,
      "controlled-provider",
    );
    assert.equal(saved.knowledge!.chronicleSource!.edited, false);
    assert.equal(calls, 1);
    assert.deepEqual(f.repo.get(f.id)!.session.characters, before);
    assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
  } finally {
    f.close();
  }
});
test("manual copied text is not evidence of AI generation; replacement can be saved directly and remains one Journal account", async () => {
  const f = await chronicleFixture();
  try {
    await executeChronicle(
      f.repo,
      cmd(f, "edit", {
        title: "Copied account",
        text: "The Table GM manually pasted a transcript excerpt.",
      }),
      f.principal,
      f.file,
    );
    await executeChronicle(f.repo, cmd(f, "save"), f.principal, f.file);
    const old = chronicleView(
      f.repo,
      f.id,
      f.actor,
      f.principal,
      f.date,
      f.file,
    ).saved!;
    assert.equal(old.knowledge!.chronicleSource!.origin, "manual");
    await executeChronicle(
      f.repo,
      cmd(f, "generate"),
      f.principal,
      f.file,
      async () => ({ text: summary }),
    );
    const pending = chronicleView(
      f.repo,
      f.id,
      f.actor,
      f.principal,
      f.date,
      f.file,
    );
    assert.match(pending.state.draft!.text, /manually pasted/);
    assert.equal(pending.state.candidate!.text, summary);
    await executeChronicle(
      f.repo,
      cmd(f, "save", { useCandidate: true }),
      f.principal,
      f.file,
    );
    const current = chronicleView(
      f.repo,
      f.id,
      f.actor,
      f.principal,
      f.date,
      f.file,
    ).saved!;
    assert.equal(current.id, old.id);
    assert.equal(current.text, summary);
    assert.equal(
      current.knowledge!.chronicleSource!.origin,
      "controlled-provider",
    );
    assert.equal(current.knowledge!.chronicleSource!.edited, false);
    assert.equal(
      f.repo.get(f.id)!.session.journal.filter((j) => j.knowledge?.chronicle)
        .length,
      1,
    );
  } finally {
    f.close();
  }
});
test("provider failure reports an error and retains manual origin rather than presenting copied text as a generated result", async () => {
  const f = await chronicleFixture();
  try {
    await executeChronicle(
      f.repo,
      cmd(f, "edit", {
        title: "Manual",
        text: "A manually entered existing account.",
      }),
      f.principal,
      f.file,
    );
    const out = await executeChronicle(
      f.repo,
      cmd(f, "generate"),
      f.principal,
      f.file,
      async () => {
        throw Error("Controlled provider rejected request");
      },
    );
    assert.equal(out.status, "provider_error");
    assert.ok(out.error);
    const v = chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file);
    assert.equal(v.state.draftSource!.origin, "manual");
    assert.equal(v.state.candidate, null);
    assert.match(v.state.draft!.text, /manually entered/);
    assert.ok(v.generationError);
  } finally {
    f.close();
  }
});
test("quarter-aware sources preserve a short Evening campsite and forage before a long Night, exclude mock events, and omit duplicated messages", async () => {
  const f = await chronicleFixture();
  try {
    const s = structuredClone(f.repo.get(f.id)!.session),
      ref = { date: f.date, quarter: "Evening", hex: "V09", activityId: null };
    s.messages.push(
      {
        id: randomUUID(),
        role: "gm",
        author: "GM",
        text: "Difficult campsite among tangled roots.",
        sceneContext: ref,
      },
      {
        id: randomUUID(),
        role: "gm",
        author: "GM",
        text: "Foraging yielded a safe meal.",
        sceneContext: ref,
      },
      {
        id: randomUUID(),
        role: "gm",
        author: "GM",
        text: "DEV_ONLY_MARKER",
        provider: "mock",
        sceneContext: ref,
      },
    );
    for (let i = 0; i < 300; i++)
      s.messages.push({
        id: randomUUID(),
        role: "gm",
        author: "GM",
        text: "A recorded ordinary Night exchange " + i,
        sceneContext: { ...ref, quarter: "Night" },
      });
    s.messages.push({ ...s.messages.at(-1)!, id: randomUUID() });
    f.repo.db.exec("BEGIN IMMEDIATE");
    writeStationarySession(f.repo, f.id, s);
    f.repo.db.exec("COMMIT");
    const context = chronicleSources(f.repo, f.id, f.date);
    assert.match(
      JSON.stringify(context.messages),
      /Difficult campsite|Foraging yielded/,
    );
    assert.doesNotMatch(JSON.stringify(context), /DEV_ONLY_MARKER/);
    assert.ok(context.messages.length <= 72);
    assert.equal(
      new Set(context.messages.map((m) => m.text)).size,
      context.messages.length,
    );
    assert.equal(context.eventsByQuarter[0].quarter, "Evening");
    assert.equal(context.partialDay, true);
  } finally {
    f.close();
  }
});

test("a fresh generated replacement can supersede a manually corrected Journal account, while a concurrent Journal correction remains protected", async () => {
  const f = await chronicleFixture();
  try {
    const { executeKnowledge } = await import(
      "../src/server/gameplay/knowledge"
    );
    await executeChronicle(
      f.repo,
      cmd(f, "edit", {
        title: "Manual account",
        text: "Copied conversation text, manually entered.",
      }),
      f.principal,
      f.file,
    );
    await executeChronicle(f.repo, cmd(f, "save"), f.principal, f.file);
    function correct(text: string) {
      const j = chronicleView(
        f.repo,
        f.id,
        f.actor,
        f.principal,
        f.date,
        f.file,
      ).saved!;
      executeKnowledge(
        f.repo,
        {
          campaignId: f.id,
          actorId: f.actor,
          runId: f.command().runId,
          operationId: randomUUID(),
          operation: "journal-save",
          id: j.id,
          revision: j.knowledge!.revision,
          title: j.title,
          text,
          visibility: "Party Known",
          action: "save",
          reason: "Table GM deliberately corrects the manual daily account.",
        },
        f.principal,
        f.file,
      );
    }
    correct("A later manually corrected account.");
    await executeChronicle(
      f.repo,
      cmd(f, "generate"),
      f.principal,
      f.file,
      async () => ({ text: summary }),
    );
    await executeChronicle(
      f.repo,
      cmd(f, "save", { useCandidate: true }),
      f.principal,
      f.file,
    );
    assert.equal(
      chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file).saved!
        .text,
      summary,
    );
    let release!: (r: any) => void;
    const pending = executeChronicle(
      f.repo,
      cmd(f, "generate"),
      f.principal,
      f.file,
      () => new Promise((r) => (release = r)),
    );
    correct("Concurrent GM correction must survive.");
    release({ text: "A newly generated candidate awaiting review." });
    await pending;
    await assert.rejects(
      executeChronicle(
        f.repo,
        cmd(f, "save", { useCandidate: true }),
        f.principal,
        f.file,
      ),
      /corrected through Journal/,
    );
    assert.equal(
      chronicleView(f.repo, f.id, f.actor, f.principal, f.date, f.file).saved!
        .text,
      "Concurrent GM correction must survive.",
    );
  } finally {
    f.close();
  }
});

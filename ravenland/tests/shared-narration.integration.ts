import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { sharedFixture } from "./shared-play-fixture";
import { backupCampaign } from "../scripts/phase7-backup";
import { adoptGMFoundation } from "../scripts/phase7-gm-foundation";
import {
  sharedConverse,
  sharedView,
  submitBatch,
} from "../src/server/gameplay/shared-play";
import { writeStationarySession } from "../src/server/gameplay/completion";
import { SqliteCampaignRepository } from "../src/server/sqlite";
const scene =
  "Describe the Dark Forest around our camp. Elyanna stands watch while the others sleep. Continue the scene naturally.";
async function fixture(adopt = true) {
  const f = await sharedFixture();
  f.repo.db.exec("BEGIN IMMEDIATE");
  const s = f.repo.get(f.id)!.session;
  s.campaign.quarter = "Night";
  s.campaign.hex = "V09";
  s.campaign.location = "Dark Forest";
  s.campaign.terrain = "Dark Forest";
  writeStationarySession(f.repo, f.id, s);
  f.repo.db.exec("COMMIT");
  if (adopt) {
    await backupCampaign({
      database: f.p.database,
      output: join(f.root, "gm-backup"),
      assets: { profile: f.p.root },
      quiesced: true,
    });
    adoptGMFoundation(f.p.root, join(f.root, "gm-backup"));
  }
  return f;
}
function envelope(f: any, text = scene) {
  return {
    ...f.command(),
    type: "declare",
    text,
    campaignRevision: f.repo.get(f.id)!.revision,
    activityRevision: null,
  };
}
function mechanics(s: any) {
  const { messages, ...rest } = s;
  void messages;
  return rest;
}
async function isolated(fn: () => Promise<void>) {
  const keys = [
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "OPENAI_MODEL",
    "RAVENLAND_AI_MODE",
  ];
  const env = Object.fromEntries(keys.map((k) => [k, process.env[k]])),
    fetch = globalThis.fetch;
  try {
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_BASE_URL;
    delete process.env.OPENAI_MODEL;
    process.env.RAVENLAND_AI_MODE = "openai";
    await fn();
  } finally {
    globalThis.fetch = fetch;
    for (const k of keys)
      if (env[k] === undefined) delete process.env[k];
      else process.env[k] = env[k];
  }
}
function response(text: string, status = 200, reason = "stop") {
  return new Response(
    JSON.stringify(
      status === 200
        ? {
            id: "chatcmpl-controlled",
            object: "chat.completion",
            created: 1,
            model: "controlled",
            choices: [
              {
                index: 0,
                finish_reason: reason,
                message: { role: "assistant", content: text },
              },
            ],
          }
        : {
            error: {
              message: "PRIVATE UPSTREAM BODY test-development-key",
              type: "invalid_request_error",
              code: "invalid_api_key",
            },
          },
    ),
    {
      status,
      headers: {
        "content-type": "application/json",
        "x-request-id": "req_controlled_narration",
      },
    },
  );
}
test("the exact Night fallback is replaced by an explicit missing-key error without any provider request or mechanical change", async () =>
  isolated(async () => {
    const f = await fixture();
    try {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        throw Error("must not call");
      };
      const before = mechanics(f.repo.get(f.id)!.session),
        c = envelope(f),
        reply = await sharedConverse(f.repo, c, f.principal, f.file);
      assert.equal(reply.status, "provider_error");
      assert.equal(reply.providerError.code, "missing_api_key");
      assert.match(reply.text, /OPENAI_API_KEY is missing/);
      assert.equal(calls, 0);
      assert.equal(reply.providerDiagnostics.attempted, false);
      assert.ok(reply.providerDiagnostics.contextBytes > 100);
      assert.equal(
        reply.text.includes("Describe what you do, roll normally"),
        false,
      );
      const s = f.repo.get(f.id)!.session;
      assert.deepEqual(mechanics(s), before);
      assert.equal(s.messages.at(-2)!.text, scene);
      assert.equal(s.messages.at(-1)!.author, "AI GM service error");
      assert.equal(s.messages.at(-1)!.provider, "application");
      const row = f.repo.db
        .prepare("SELECT * FROM phase7_shared_batches WHERE id=?")
        .get(c.operationId)!;
      assert.equal(row.status, "provider_error");
      assert.equal(row.model_calls, 0);
      assert.equal(
        f.repo.db
          .prepare("SELECT status FROM phase7_gm_turns WHERE id=?")
          .get(c.operationId)!.status,
        "provider_error",
      );
      const replay = await sharedConverse(f.repo, c, f.principal, f.file);
      assert.equal(replay.providerError.code, "missing_api_key");
      assert.equal(
        f.repo.get(f.id)!.session.messages.length,
        s.messages.length,
      );
    } finally {
      f.close();
    }
  }));
test("mock mode with a present key explicitly disables narration instead of pretending to be an AI GM", async () =>
  isolated(async () => {
    const f = await fixture();
    try {
      process.env.OPENAI_API_KEY = "test-development-key";
      process.env.RAVENLAND_AI_MODE = "mock";
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        throw Error("must not call");
      };
      const reply = await sharedConverse(
        f.repo,
        envelope(f),
        f.principal,
        f.file,
      );
      assert.equal(reply.providerError.code, "mock_mode");
      assert.match(reply.text, /RAVENLAND_AI_MODE=mock/);
      assert.equal(calls, 0);
    } finally {
      f.close();
    }
  }));
test("actual SDK controlled transport gets the exact player request and current sheets, then displays verbatim narration and a coherent second turn", async () =>
  isolated(async () => {
    const f = await fixture();
    try {
      process.env.OPENAI_API_KEY = "test-development-key";
      const requests: any[] = [];
      const first =
        "Rain beads on the black fir needles. A wolf howls far beyond the embers. Elyanna watches the sleeping camp; the path remains a shadow between ancient roots.";
      const second =
        "Elyanna studies the shadowed path. The distant howl fades; rain taps steadily on the fir boughs.";
      globalThis.fetch = async (input, init) => {
        const request =
          input instanceof Request ? input : new Request(input as string, init);
        requests.push(await request.json());
        return response(
          JSON.stringify({ text: requests.length === 1 ? first : second }),
        );
      };
      const before = mechanics(f.repo.get(f.id)!.session);
      const a = await sharedConverse(f.repo, envelope(f), f.principal, f.file);
      assert.equal(a.text, first);
      assert.equal(a.providerDiagnostics.status, "succeeded");
      assert.equal(
        a.providerDiagnostics.providerRequestId,
        "req_controlled_narration",
      );
      const input = JSON.parse(requests[0].messages.at(-1).content);
      assert.equal(input.input, scene);
      assert.equal(input.clock.hex, "V09");
      assert.equal(input.clock.quarter, "Night");
      assert.ok(input.party.some((p: any) => p.name === "Elyanna"));
      assert.match(requests[0].messages[0].content, /immersive storytelling/);
      assert.match(requests[0].messages[0].content, /roll is needed only/);
      const follow =
        "Elyanna looks more closely at the shadowed path, careful not to wake anyone.";
      const b = await sharedConverse(
        f.repo,
        envelope(f, follow),
        f.principal,
        f.file,
      );
      assert.equal(b.text, second);
      assert.equal(
        JSON.parse(requests[1].messages.at(-1).content).input,
        follow,
      );
      assert.ok(
        JSON.parse(requests[1].messages.at(-1).content).conversation.some(
          (m: any) => m.text === first,
        ),
      );
      assert.equal(requests.length, 2);
      assert.deepEqual(mechanics(f.repo.get(f.id)!.session), before);
      const reopened = new SqliteCampaignRepository(f.p.database, {
        readOnly: true,
      });
      try {
        assert.equal(reopened.get(f.id)!.session.messages.at(-1)!.text, second);
      } finally {
        reopened.close();
      }
      assert.ok(
        sharedView(
          f.repo,
          f.id,
          f.actor,
          f.principal,
        )!.providerDiagnostics.every(
          (d) => d.diagnostics.status === "succeeded",
        ),
      );
    } finally {
      f.close();
    }
  }));
for (const kind of [
  "unauthorized",
  "quota",
  "invalid-json",
  "empty",
  "truncated",
])
  test(`provider ${kind} is visible and safely diagnosed without generic narration`, async () =>
    isolated(async () => {
      const f = await fixture();
      try {
        process.env.OPENAI_API_KEY = "test-development-key";
        let calls = 0;
        globalThis.fetch = async () => {
          calls++;
          if (kind === "unauthorized") return response("", 401);
          if (kind === "quota") return response("", 429);
          if (kind === "invalid-json")
            return response("not JSON PRIVATE UPSTREAM BODY");
          if (kind === "empty") return response(JSON.stringify({ text: "" }));
          return response(JSON.stringify({ text: "truncated" }), 200, "length");
        };
        const before = mechanics(f.repo.get(f.id)!.session),
          c = envelope(f),
          result = await sharedConverse(f.repo, c, f.principal, f.file);
        assert.equal(calls, 1);
        assert.equal(result.status, "provider_error");
        assert.equal(result.providerDiagnostics.attempted, true);
        assert.equal(result.providerDiagnostics.status, "failed");
        assert.equal(
          result.providerDiagnostics.providerRequestId,
          "req_controlled_narration",
        );
        assert.equal(result.text.includes("PRIVATE UPSTREAM BODY"), false);
        assert.equal(
          JSON.stringify(result.providerDiagnostics).includes(
            "test-development-key",
          ),
          false,
        );
        assert.equal(
          result.text.includes("roll normally on your sheets"),
          false,
        );
        assert.deepEqual(mechanics(f.repo.get(f.id)!.session), before);
        await sharedConverse(f.repo, c, f.principal, f.file);
        assert.equal(calls, 1);
      } finally {
        f.close();
      }
    }));
test("C.2 profiles also route an explicit scene description around the activity parser", async () =>
  isolated(async () => {
    const f = await fixture(false);
    try {
      const before = mechanics(f.repo.get(f.id)!.session);
      let input: any;
      const result = await sharedConverse(
        f.repo,
        envelope(f),
        f.principal,
        f.file,
        async (c) => {
          input = c;
          return { text: "The forest breathes around the sleeping camp." };
        },
      );
      assert.equal(
        result.text,
        "The forest breathes around the sleeping camp.",
      );
      assert.equal(input.input, scene);
      assert.deepEqual(mechanics(f.repo.get(f.id)!.session), before);
    } finally {
      f.close();
    }
  }));
test("an explicit Table GM mechanical ruling remains deterministic with no AI request", async () =>
  isolated(async () => {
    const f = await fixture();
    try {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        throw Error("must not call");
      };
      await submitBatch(
        f.repo,
        {
          campaignId: f.id,
          actorId: f.actor,
          runId: f.command().runId,
          operationId: randomUUID(),
          operation: "adjust",
          characterId: f.actor,
          field: "cond-cold",
          value: true,
          reason: "Table GM confirms the established Cold condition.",
        },
        f.principal,
        f.file,
      );
      assert.equal(calls, 0);
      assert.equal(
        f.repo.get(f.id)!.session.characters.find((c) => c.id === f.actor)!
          .sheet!["cond-cold"],
        true,
      );
    } finally {
      f.close();
    }
  }));
for (const available of [true, false])
  test(`shared quarter narration ${available ? "keeps valid prose longer than the old 1600-character cutoff" : "shows missing configuration while preserving the already committed clock"}`, async () =>
    isolated(async () => {
      const f = await fixture();
      try {
        f.repo.db.exec("BEGIN IMMEDIATE");
        const s = f.repo.get(f.id)!.session;
        s.campaign.quarter = "Evening";
        writeStationarySession(f.repo, f.id, s);
        f.repo.db.exec("COMMIT");
        f.plan();
        for (const p of ["camp", "forage", "watch"]) f.roll(p);
        f.quarter({ operation: "complete" });
        const before = mechanics(f.repo.get(f.id)!.session);
        let calls = 0;
        const text =
          "The fir branches glitter with rain above the sleeping camp. ".repeat(
            35,
          );
        if (available) process.env.OPENAI_API_KEY = "test-development-key";
        globalThis.fetch = async () => {
          calls++;
          return response(JSON.stringify({ text }));
        };
        const { narrateTransition } = await import(
          "../src/server/gameplay/transition-narration"
        );
        await narrateTransition(f.repo, f.id, undefined, f.file);
        const row = f.repo.db
          .prepare("SELECT * FROM phase7_transition_narrations")
          .get()!;
        assert.equal(calls, available ? 1 : 0);
        assert.equal(row.model_calls, available ? 1 : 0);
        assert.equal(row.status, available ? "complete" : "provider_error");
        if (available) assert.equal(row.text, text);
        else assert.match(String(row.text), /OPENAI_API_KEY is missing/);
        const after = mechanics(f.repo.get(f.id)!.session);
        delete (before as any).journal;
        delete (after as any).journal;
        assert.deepEqual(after, before);
        assert.equal(f.repo.get(f.id)!.session.campaign.quarter, "Night");
        await narrateTransition(f.repo, f.id, undefined, f.file);
        assert.equal(calls, available ? 1 : 0);
      } finally {
        f.close();
      }
    }));
test("null or malformed optional roll hints never discard otherwise valid narration", async () =>
  isolated(async () => {
    const f = await fixture();
    try {
      process.env.OPENAI_API_KEY = "test-development-key";
      for (const rolls of [null, { invalid: "hint" }]) {
        const text =
          "Firelight moves across the ancient roots as Elyanna watches the sleeping camp.";
        globalThis.fetch = async () =>
          response(JSON.stringify({ text, rolls }));
        const result = await sharedConverse(
          f.repo,
          envelope(f),
          f.principal,
          f.file,
        );
        assert.equal(result.text, text);
        assert.equal(result.providerError, null);
        assert.equal(result.providerDiagnostics.rollMetadataIgnored, true);
        const row = f.repo.db
          .prepare(
            "SELECT packet_json FROM phase7_shared_batches ORDER BY rowid DESC LIMIT 1",
          )
          .get()!;
        assert.deepEqual(JSON.parse(String(row.packet_json)).requested, []);
      }
    } finally {
      f.close();
    }
  }));

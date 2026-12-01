import { SharedGMFailure } from "./shared-provider";
import {
  gmEnabled,
  gmLane,
  orderedTurn,
  assertCurrentGMTurn,
} from "./gm-turns";
import { tellGM, sharedView, gmContext } from "./shared-play";
import { sharedEnabled } from "./shared-store";
import OpenAI from "openai";
import type { SqliteCampaignRepository } from "../sqlite";
import { serverAIConfig } from "../ai/config";
import { testRun } from "./test-runs";
import { hasCompletion } from "./completion-upgrade";
export type TransitionNarrator = (packet: unknown) => Promise<string>;
export async function narrateTransition(
  repo: SqliteCampaignRepository,
  id: string,
  narrator?: TransitionNarrator,
  file?: string,
  completionId?: string,
) {
  if (!hasCompletion(repo)) return;
  const run = testRun(repo, id);
  if (!run) return;
  const row = repo.db
    .prepare(
      "SELECT c.*,n.status,n.text FROM phase7_completions c JOIN phase7_transition_narrations n ON n.completion_id=c.id WHERE c.campaign_id=? AND c.run_id=? AND n.status='pending' AND (? IS NULL OR c.id=?) ORDER BY c.rowid LIMIT 1",
    )
    .get(id, run.id, completionId ?? null, completionId ?? null);
  if (!row) return;
  const packet = JSON.parse(String(row.packet_json));
  const current = repo.get(id)!.session.campaign;
  if (
    gmEnabled(repo, id) &&
    (packet.to.date !== current.date ||
      packet.to.quarter !== current.quarter ||
      packet.to.hex !== current.hex)
  ) {
    repo.db
      .prepare(
        "UPDATE phase7_transition_narrations SET status='fallback' WHERE completion_id=? AND status='pending'",
      )
      .run(row.id);
    return;
  }
  if (gmEnabled(repo, id) && !gmLane.getStore()) {
    const actor = repo.get(id)!.session.characters[0]?.id;
    if (!actor) return;
    await orderedTurn(
      repo,
      {
        campaignId: id,
        actorId: actor,
        runId: run.id,
        operationId: String(row.id),
      },
      {
        playerId: String(row.actor_id),
        grants: [{ campaignId: id, characterIds: [actor] }],
      },
      "transition",
      { completionId: row.id },
      async () => {
        await narrateTransition(repo, id, narrator, file, completionId);
        return { completionId: row.id };
      },
      file,
    );
    return;
  }
  const shared = sharedEnabled(repo, id);
  const config = serverAIConfig(),
    configured =
      !!narrator || (config.provider === "openai" && config.configured);
  const claim = repo.db
    .prepare(
      "UPDATE phase7_transition_narrations SET status=?,model_calls=? WHERE completion_id=? AND status='pending'",
    )
    .run(
      shared || configured ? "processing" : "fallback",
      configured ? 1 : 0,
      row.id,
    );
  if (!claim.changes || (!shared && !configured)) return;
  const fallback = String(row.text);
  const safePacket = {
    from: packet.from,
    to: packet.to,
    location: packet.location,
    weather: packet.weather,
    activities: packet.assignments,
    outcomes: packet.rolls.filter(
      (r: { procedure: string }) =>
        !["camp-mishap", "camp-target", "forage-mishap"].includes(r.procedure),
    ),
    campsite: packet.campsite,
    injuries: shared ? [] : packet.injuries,
    pendingNarrativeCheckpoints: [],
    consequences: packet.effects.filter(
      (x: { kind: string }) => x.kind !== "poisonous-vegetables",
    ),
    encounterDisposition: packet.encounter.disposition,
    committed: true,
  };
  const lane = gmLane.getStore();
  const modelPacket =
    gmEnabled(repo, id) && lane
      ? {
          ...gmContext(
            repo,
            id,
            sharedView(repo, id, lane.actor, lane.principal)!,
            "Continue the current scene",
          ),
          transition: safePacket,
          input:
            "Narrate the committed transition, preserving the current scene and recorded outcomes. Keep text under 1500 characters. Do not perform another transition or change mechanics.",
        }
      : safePacket;
  let text = fallback,
    status = "fallback",
    modelCalls = configured ? 1 : 0;
  try {
    const scene = await (
      narrator ??
      (shared
        ? async (data: unknown) => (await tellGM(data)).text
        : async (data) => {
            const r = await new OpenAI({
              apiKey: process.env.OPENAI_API_KEY,
              timeout: config.timeoutMs,
              maxRetries: 0,
            }).chat.completions.create({
              model: config.model,
              max_completion_tokens: 800,
              messages: [
                {
                  role: "system",
                  content: shared
                    ? "You are the active AI Game Master. Narrate this completed quarter and lead naturally into the recorded next quarter, using the committed outcomes and supplies summary. Offer a useful next choice. This packet is authoritative; do not invent rolls, costs, recovery, encounters, hidden facts or an additional time transition. Never choose Push, spend WP, share supplies, or reveal private information. Keep the response under 180 words. No tools or state changes occur through prose."
                    : "Narrate the atmosphere of the committed stationary quarter transition. The immutable engine summary is displayed separately. Provide at most 120 words of scenery only. Never invent actions, encounters, danger, safety, recovery, resources, injuries, successes, dice, quantities, elapsed time, campsite quality or hidden facts. A synthetic encounter waiver is not a completed encounter check. Use only the recorded weather and location. No tools and no mechanical instructions.",
                },
                { role: "user", content: JSON.stringify(data) },
              ],
            });
            return r.choices[0]?.message.content ?? "";
          })
    )(modelPacket);
    if (
      scene.length <= (shared ? 8000 : 1600) &&
      (shared ||
        !/\b(snake|wolf|bear|animal|creature|enemy|ambush|stranger|traveler|rider|merchant|monster|undead|demon|threat|appears?|approaches?|camp|forag\w*|slept|rested|injur\w*|recover\w*|heal\w*|food|water|vegetables?|damage|willpower|attack\w*|encounter\w*|dead|death|strength|agility|wits|empathy|lost|broken|safe|morning|evening|night|day|\d+)\b/i.test(
          scene,
        ))
    ) {
      text = shared ? scene : fallback + "\n\n" + scene;
      status = "complete";
    }
  } catch (error) {
    if (shared && error instanceof SharedGMFailure) {
      text = fallback + "\n\nAI GM service error: " + error.message;
      status = "provider_error";
      modelCalls = error.diagnostics.attempted ? 1 : 0;
    }
    /* The transaction is already committed. Never rerun it to repair prose. */
  }
  assertCurrentGMTurn();
  repo.db
    .prepare(
      "UPDATE phase7_transition_narrations SET status=?,text=?,model_calls=? WHERE completion_id=?",
    )
    .run(status, text, modelCalls, row.id);
  if (testRun(repo, id)?.id !== run.id) return;
  repo.db.exec("BEGIN IMMEDIATE");
  try {
    const record = repo.get(id)!;
    const message = record.session.messages.find((m) => m.id === row.id),
      journal = record.session.journal.find((j) => j.id === row.id);
    if (message) {
      message.text = text;
      if (shared) {
        message.author =
          status === "provider_error"
            ? "Quarter-Day Controller · AI GM service error"
            : "AI Game Master";
        message.provider =
          status === "complete"
            ? narrator
              ? "mock"
              : "openai"
            : "application";
      }
    }
    if (journal) journal.text = text;
    repo.db
      .prepare(
        "UPDATE phase7_events SET payload_json=json_set(payload_json,'$.text',?) WHERE id=? AND campaign_id=?",
      )
      .run(text, row.id, id);
    repo.db
      .prepare(
        "UPDATE campaigns SET public_state=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?",
      )
      .run(
        JSON.stringify(record.session),
        new Date().toISOString(),
        id,
        record.revision,
      );
    repo.db.exec("COMMIT");
  } catch (e) {
    repo.db.exec("ROLLBACK");
    throw e;
  }
}

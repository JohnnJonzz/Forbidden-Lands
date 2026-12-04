import { AsyncLocalStorage } from "node:async_hooks";
import type { SqliteCampaignRepository } from "../sqlite";
import type { CharacterPrincipal } from "../character-access";
import { requireCharacterAccess } from "../character-access";
import { requireProfile } from "./profile";
import { assertRun, testRun } from "./test-runs";
import { digest, currentActivity } from "./roll-store";
import { writeStationarySession } from "./completion";
import { serverAIConfig } from "../ai/config";
const globalState = globalThis as typeof globalThis & {
  ravenGMContext?: AsyncLocalStorage<{
    repo: SqliteCampaignRepository;
    id: string;
    turnId: string;
    principal: CharacterPrincipal;
    actor: string;
  }>;
};
export const gmLane = (globalState.ravenGMContext ??= new AsyncLocalStorage());
export function gmEnabled(repo: SqliteCampaignRepository, id: string) {
  return (
    !!repo.db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='phase7_gm_settings'")
      .get() &&
    !!repo.db
      .prepare("SELECT 1 FROM phase7_gm_settings WHERE campaign_id=?")
      .get(id)
  );
}
export function modelAttempt(bytes: number, kind = "openai") {
  const lane = gmLane.getStore();
  if (lane)
    lane.repo.db
      .prepare(
        "UPDATE phase7_gm_turns SET model_calls=model_calls+1,context_bytes=MAX(context_bytes,?),provider_kind=?,updated_at=? WHERE id=?",
      )
      .run(bytes, kind, new Date().toISOString(), lane.turnId);
}
function scene(repo: SqliteCampaignRepository, id: string) {
  const s = repo.get(id)!.session;
  return {
    date: s.campaign.date,
    quarter: s.campaign.quarter,
    hex: s.campaign.hex,
    activityId: currentActivity(repo, id)?.id ?? null,
  };
}
export function recoverExpiredTurns(
  repo: SqliteCampaignRepository,
  id: string,
  now = Date.now(),
) {
  if (!gmEnabled(repo, id)) return;
  repo.db
    .prepare(
      "UPDATE phase7_gm_turns SET status='interrupted',result_json=?,updated_at=? WHERE campaign_id=? AND status IN ('processing','queued') AND (lease_until<? OR run_id<>?)",
    )
    .run(
      JSON.stringify({
        status: "clarification",
        text: "The GM response was interrupted. Your message and saved dice remain available; no model call or mechanical action was repeated.",
      }),
      new Date(now).toISOString(),
      id,
      now,
      testRun(repo, id)!.id,
    );
}
export function gmTurnView(repo: SqliteCampaignRepository, id: string) {
  if (!gmEnabled(repo, id)) return null;
  return repo.db
    .prepare(
      "SELECT id,sequence,kind,player_id,character_id,status,lease_until,created_at,updated_at FROM phase7_gm_turns WHERE campaign_id=? AND run_id=? ORDER BY sequence DESC LIMIT 40",
    )
    .all(id, testRun(repo, id)!.id)
    .reverse()
    .map((row) => ({
      ...row,
      status:
        ["queued", "processing"].includes(String(row.status)) &&
        Number(row.lease_until) < Date.now()
          ? "interrupted"
          : row.status,
    }));
}
export async function orderedTurn<T>(
  repo: SqliteCampaignRepository,
  c: {
    campaignId: string;
    actorId: string;
    runId: string;
    operationId: string;
  },
  principal: CharacterPrincipal | null,
  kind: "chat" | "batch" | "transition",
  identity: unknown,
  callback: () => Promise<T>,
  file?: string,
): Promise<T> {
  if (!gmEnabled(repo, c.campaignId)) return callback();
  if (gmLane.getStore()?.id === c.campaignId) return callback();
  const profile = requireProfile(repo, file);
  if (profile.campaignId !== c.campaignId)
    throw Error("Wrong enrolled campaign.");
  requireCharacterAccess(principal, c.campaignId, c.actorId);
  assertRun(repo, c.campaignId, c.runId);
  const fp = digest({
      kind,
      identity,
      player: principal!.playerId,
      actor: c.actorId,
    }),
    db = repo.db,
    accepted = scene(repo, c.campaignId),
    stamp = new Date().toISOString(),
    timeout = Math.max(15000, serverAIConfig().timeoutMs) + 15000;
  recoverExpiredTurns(repo, c.campaignId);
  db.exec("BEGIN IMMEDIATE");
  try {
    const old = db
      .prepare("SELECT * FROM phase7_gm_turns WHERE id=?")
      .get(c.operationId);
    if (old) {
      if (
        old.campaign_id !== c.campaignId ||
        old.run_id !== c.runId ||
        old.fingerprint !== fp
      )
        throw Error(
          "This message ID belongs to another request or authenticated identity.",
        );
      if (old.result_json) {
        db.exec("COMMIT");
        return JSON.parse(String(old.result_json));
      }
      if (old.status === "processing") {
        db.exec("COMMIT");
        return {
          status: "clarification",
          text: "This shared GM turn is already processing. Its saved response will appear in the conversation.",
          pending: true,
        } as T;
      }
    } else {
      db.prepare(
        "INSERT INTO phase7_gm_turns(id,campaign_id,run_id,kind,player_id,character_id,fingerprint,status,scene_json,lease_until,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        c.operationId,
        c.campaignId,
        c.runId,
        kind,
        principal!.playerId,
        c.actorId,
        fp,
        "queued",
        JSON.stringify(accepted),
        Date.now() + timeout,
        stamp,
        stamp,
      );
      if (kind === "chat") {
        const text = String((identity as { text?: string }).text ?? "").slice(
          0,
          3000,
        );
        const s = structuredClone(repo.get(c.campaignId)!.session);
        s.messages.push({
          id: c.operationId,
          role: "player",
          author:
            s.characters.find((x) => x.id === c.actorId)?.name ?? "Player",
          text,
          playerId: principal!.playerId,
          characterId: c.actorId,
          createdAt: stamp,
          aiRequestId: c.operationId,
          sceneContext: accepted,
        });
        writeStationarySession(repo, c.campaignId, s);
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
  const waitUntil = Date.now() + timeout * 3;
  while (Date.now() < waitUntil) {
    assertRun(repo, c.campaignId, c.runId);
    recoverExpiredTurns(repo, c.campaignId);
    db.exec("BEGIN IMMEDIATE");
    let claimed = false;
    try {
      const own = db
        .prepare("SELECT * FROM phase7_gm_turns WHERE id=?")
        .get(c.operationId)!;
      if (own.result_json) {
        db.exec("COMMIT");
        return JSON.parse(String(own.result_json));
      }
      const first = db
        .prepare(
          "SELECT id FROM phase7_gm_turns WHERE campaign_id=? AND run_id=? AND status IN ('queued','processing') ORDER BY sequence LIMIT 1",
        )
        .get(c.campaignId, c.runId);
      if (first?.id === c.operationId && own.status === "queued") {
        db.prepare(
          "UPDATE phase7_gm_turns SET status='processing',lease_until=?,updated_at=? WHERE id=?",
        ).run(Date.now() + timeout, new Date().toISOString(), c.operationId);
        claimed = true;
      } else
        db.prepare(
          "UPDATE phase7_gm_turns SET lease_until=? WHERE id=? AND status='queued'",
        ).run(Date.now() + timeout, c.operationId);
      db.exec("COMMIT");
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw e;
    }
    if (claimed) {
      try {
        const result = await gmLane.run(
          {
            repo,
            id: c.campaignId,
            turnId: c.operationId,
            principal: principal!,
            actor: c.actorId,
          },
          () => {
            assertCurrentGMTurn();
            return callback();
          },
        );
        assertRun(repo, c.campaignId, c.runId);
        const stored = db
          .prepare("SELECT status FROM phase7_gm_turns WHERE id=?")
          .get(c.operationId);
        if (stored?.status !== "processing")
          throw Error(
            "This GM lease expired; the late response was not accepted.",
          );
        db.prepare(
          "UPDATE phase7_gm_turns SET status=?,result_json=?,updated_at=? WHERE id=?",
        ).run(
          (result as { providerError?: unknown })?.providerError
            ? "provider_error"
            : "complete",
          JSON.stringify(result),
          new Date().toISOString(),
          c.operationId,
        );
        return result;
      } catch (e) {
        const text = (e as Error).message;
        const result = { status: "clarification", text };
        db.prepare(
          "UPDATE phase7_gm_turns SET status='failed',result_json=?,updated_at=? WHERE id=? AND status='processing'",
        ).run(JSON.stringify(result), new Date().toISOString(), c.operationId);
        throw e;
      }
    }
    await new Promise((r) => setTimeout(r, 75));
  }
  return {
    status: "clarification",
    text: "Your message is queued in the shared conversation. Retry this same message ID to resume waiting; do not resend it as a new action.",
    pending: true,
  } as T;
}

export function assertCurrentGMTurn() {
  const lane = gmLane.getStore();
  if (!lane) return;
  const row = lane.repo.db
    .prepare(
      "SELECT status,lease_until,scene_json FROM phase7_gm_turns WHERE id=?",
    )
    .get(lane.turnId);
  if (
    row &&
    digest(JSON.parse(String(row.scene_json))) !==
      digest(scene(lane.repo, lane.id))
  )
    throw Error(
      "The current scene changed while the GM was responding. Saved dice remain unchanged.",
    );
  if (row?.status !== "processing" || Number(row.lease_until) < Date.now())
    throw Error("This GM response expired. Saved dice remain unchanged.");
}

// A world action may change its own scene only inside the same owning turn's
// validated transaction. This does not relax stale-scene checks for other writes.
export function synchronizeOwnedWorldScene(repo: SqliteCampaignRepository, id: string, operationId: string) {
  const lane = gmLane.getStore();
  if (!repo.db.isTransaction) throw Error('World scene synchronization requires a transaction.');
  if (!lane) return; // service-level tests and explicit application-owned callers
  if (lane.repo !== repo || lane.id !== id || lane.turnId !== operationId)
    throw Error('World action does not own the current GM turn.');
  const changed = repo.db.prepare("UPDATE phase7_gm_turns SET scene_json=?,updated_at=? WHERE id=? AND campaign_id=? AND status='processing' AND lease_until>?")
    .run(JSON.stringify(scene(repo, id)), new Date().toISOString(), operationId, id, Date.now());
  if (!changed.changes) throw Error('The GM turn expired before world placement. No placement was committed.');
}

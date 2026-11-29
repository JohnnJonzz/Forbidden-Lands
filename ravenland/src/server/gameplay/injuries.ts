import { injuryProgress, injuryClockFor } from "../../lib/injury-timeline";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SqliteCampaignRepository } from "../sqlite";
import type { CharacterPrincipal } from "../character-access";
import { requireCharacterAccess } from "../character-access";
import { tableGM } from "../narrative/authority";
import { requireProfile } from "./profile";
import { assertRun } from "./test-runs";
import { digest } from "./roll-store";
import { writeStationarySession } from "./completion";
import { injuryRecordSchema } from "../../lib/injury-schema";
const schema = z
  .object({
    campaignId: z.string().uuid(),
    actorId: z.string(),
    characterId: z.string(),
    injuryId: z.string().uuid(),
    runId: z.string().uuid(),
    operationId: z.string().uuid(),
    operation: z.enum(["preview", "correct", "void", "heal"]),
    revision: z.number().int(),
    previewHash: z.string().optional(),
    reason: z.string().min(12).max(1200),
    patch: injuryRecordSchema
      .partial()
      .omit({ id: true, recordedAt: true, status: true })
      .optional(),
  })
  .strict();
export function reviewInjury(
  repo: SqliteCampaignRepository,
  raw: unknown,
  p: CharacterPrincipal | null,
  file?: string,
) {
  const c = schema.parse(raw);
  const profile = requireProfile(repo, file);
  if (profile.campaignId !== c.campaignId)
    throw Error(
      "This injury does not belong to the enrolled profile campaign.",
    );
  requireCharacterAccess(p, c.campaignId, c.actorId);
  if (!tableGM(repo, c.campaignId, p).isTableGM)
    throw Error("Injury correction requires the actual Table GM.");
  const db = repo.db;
  db.exec("BEGIN IMMEDIATE");
  try {
    assertRun(repo, c.campaignId, c.runId);
    const r = repo.get(c.campaignId)!,
      ch = r.session.characters.find((x) => x.id === c.characterId),
      injury = ch?.sheet?.injuries?.find((x) => x.id === c.injuryId);
    if (!injury) throw Error("Injury not found.");
    const hash = digest({ injury, revision: r.revision, runId: c.runId });
    if (c.operation === "preview") {
      db.exec("COMMIT");
      return {
        revision: r.revision,
        hash,
        injury,
        warning:
          "Correct or void only this injury record and its active restriction. Previously committed attribute damage, Push costs and unrelated consequences are not reversed.",
      };
    }
    const fp = digest(c),
      old = db
        .prepare(
          "SELECT * FROM phase7_quarter_commands WHERE campaign_id=? AND operation_id=?",
        )
        .get(c.campaignId, c.operationId);
    if (old) {
      if (old.fingerprint !== fp)
        throw Error("Injury operation ID was reused.");
      db.exec("COMMIT");
      return JSON.parse(String(old.result_json));
    }
    if (c.revision !== r.revision || c.previewHash !== hash)
      throw Error(
        "The injury or campaign changed. Review the current injury again.",
      );
    if (
      c.operation === "heal" &&
      !injuryProgress(injury, injuryClockFor(r.session)).startsWith(
        "Healing due",
      )
    )
      throw Error(
        "The unified calendar has not reached this injury’s established healing deadline.",
      );
    const after = injuryRecordSchema.parse(
      c.operation === "heal"
        ? { ...injury, status: "healed" }
        : c.operation === "void"
          ? { ...injury, status: "voided" }
          : { ...injury, ...c.patch },
    );
    ch!.sheet!.injuries = ch!.sheet!.injuries!.map((x) =>
      x.id === injury.id ? after : x,
    );
    writeStationarySession(repo, r.id, r.session);
    db.prepare(
      "INSERT INTO phase7_injury_audit VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      randomUUID(),
      r.id,
      c.runId,
      c.characterId,
      c.injuryId,
      c.operation,
      JSON.stringify(injury),
      JSON.stringify(after),
      c.reason,
      p!.playerId,
      new Date().toISOString(),
    );
    const result = { injury: after };
    db.prepare("INSERT INTO phase7_quarter_commands VALUES (?,?,?,?)").run(
      r.id,
      c.operationId,
      fp,
      JSON.stringify(result),
    );
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}

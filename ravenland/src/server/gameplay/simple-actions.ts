import { encounterStationary } from './encounters/director';
import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { SqliteCampaignRepository } from "../sqlite";
import type { CharacterPrincipal } from "../character-access";
import { requireCharacterAccess } from "../character-access";
import { tableGM } from "../narrative/authority";
import { requireProfile } from "./profile";
import { simpleMode } from "./simple-mode";
import { assertRun } from "./test-runs";
import { digest } from "./roll-store";
import { writeStationarySession } from "./completion";
import { advanceQuarter } from "../../lib/journey/clock";
import { placeSimpleParty } from "../map/simple-position";
const base = {
  campaignId: z.string().uuid(),
  actorId: z.string(),
  runId: z.string().uuid(),
  operationId: z.string().uuid(),
  revision: z.number().int().positive(),
  reason: z.string().trim().min(3).max(1000),
};
export const simpleCommand = z.discriminatedUnion("operation", [
  z.object({ ...base, operation: z.literal("advance") }).strict(),
  z
    .object({
      ...base,
      operation: z.literal("condition"),
      characterId: z.string(),
      condition: z.enum(["cold", "hungry", "thirsty", "sleepy"]),
      value: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...base,
      operation: z.literal("move"),
      hex: z.string().regex(/^[A-Z]{1,2}\d{2}$/),
    })
    .strict(),
]);
export function simpleAction(
  repo: SqliteCampaignRepository,
  raw: unknown,
  principal: CharacterPrincipal | null,
  file?: string,
) {
  const c = simpleCommand.parse(raw),
    profile = requireProfile(repo, file);
  if (profile.campaignId !== c.campaignId || !simpleMode(repo, c.campaignId))
    throw Error("This operation requires the clean Simplified AI GM campaign.");
  requireCharacterAccess(principal, c.campaignId, c.actorId);
  if (!tableGM(repo, c.campaignId, principal).isTableGM)
    throw Error("Actual Table GM authorization is required.");
  const db = repo.db;
  db.exec("BEGIN IMMEDIATE");
  try {
    assertRun(repo, c.campaignId, c.runId);
    const fp = digest({ c, player: principal!.playerId }),
      receipt = db
        .prepare(
          "SELECT * FROM phase72_commands WHERE campaign_id=? AND operation_id=?",
        )
        .get(c.campaignId, c.operationId);
    if (receipt) {
      if (receipt.fingerprint !== fp)
        throw Error("Operation ID reused with different parameters.");
      db.exec("COMMIT");
      return { ...JSON.parse(String(receipt.result_json)), replayed: true };
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM phase7_gm_turns WHERE campaign_id=? AND status='processing' AND lease_until>?",
        )
        .get(c.campaignId, Date.now())
    )
      throw Error(
        "Wait for the current AI response before changing the scene.",
      );
    const r = repo.get(c.campaignId)!;
    if (r.revision !== c.revision)
      throw Error("Campaign changed. Refresh before applying this ruling.");
    const s = structuredClone(r.session),
      before = structuredClone(s);
    if (c.operation === "condition") {
      const ch = s.characters.find((x) => x.id === c.characterId);
      if (!ch?.sheet) throw Error("Choose an actual character.");
      ch.sheet[("cond-" + c.condition) as "cond-cold"] = c.value;
    } else if (c.operation === "advance") {
      s.calendarState ??= {
        anchorDate: s.campaign.date,
        anchorQuarter: s.campaign.quarter,
        elapsedQuarters: 0,
      };
      Object.assign(
        s.campaign,
        advanceQuarter(
          s.campaign.date,
          s.campaign.quarter,
          s.environment?.calendar,
        ),
      );
      s.calendarState.elapsedQuarters++;
    } else placeSimpleParty(repo, s, c.hex);
    const result = {
      operation: c.operation,
      clock: {
        date: s.campaign.date,
        quarter: s.campaign.quarter,
        hex: s.campaign.hex,
      },
      replayed: false,
    };
    s.messages.push({
      id: randomUUID(),
      role: "gm",
      author: "Table GM ruling",
      provider: "application",
      createdAt: new Date().toISOString(),
      sceneContext: {
        date: s.campaign.date,
        quarter: s.campaign.quarter,
        hex: s.campaign.hex,
        activityId: null,
      },
      text:
        c.operation === "condition"
          ? `${s.characters.find((x) => x.id === c.characterId)!.name}: ${c.condition} ${c.value ? "applied" : "removed"}. ${c.reason}`
          : c.operation === "advance"
            ? `Table GM advanced the clock to ${s.campaign.date}, ${s.campaign.quarter}. ${c.reason}`
            : `Table GM moved the party to ${s.campaign.hex}. ${c.reason}`,
    });
    writeStationarySession(repo, c.campaignId, s);
    if(c.operation==="advance") encounterStationary(repo,c.campaignId,c.operationId,before,s);
    const projection = (x: typeof s) => ({
      campaign: x.campaign,
      calendarState: x.calendarState,
      conditions: x.characters.map((ch) => ({
        id: ch.id,
        conditions: Object.fromEntries(
          Object.entries(ch.sheet ?? {}).filter(([k]) => k.startsWith("cond-")),
        ),
      })),
    });
    db.prepare("INSERT INTO phase72_audit VALUES (?,?,?,?,?,?,?,?)").run(
      randomUUID(),
      c.campaignId,
      principal!.playerId,
      c.operation,
      JSON.stringify(projection(before)),
      JSON.stringify(projection(s)),
      c.reason,
      new Date().toISOString(),
    );
    db.prepare("INSERT INTO phase72_commands VALUES (?,?,?,?)").run(
      c.campaignId,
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

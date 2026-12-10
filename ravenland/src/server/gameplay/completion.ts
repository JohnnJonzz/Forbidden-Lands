import { establishElapsedWeather } from './daily-weather';
import { simpleMode, rejectProcedural } from "./simple-mode";
import {
  sharedEnabled,
  sharedBaseline,
  sharedNeeds,
  sharedSatisfied,
  needsCheckpoint,
  sharedNeedsDue,
} from "./shared-store";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SqliteCampaignRepository } from "../sqlite";
import type { CharacterPrincipal } from "../character-access";
import { requireCharacterAccess, mayReadCharacter } from "../character-access";
import { tableGM } from "../narrative/authority";
import { requireProfile } from "./profile";
import { testRun, assertRun } from "./test-runs";
import { hasCompletion, isCompletionActivity } from "./completion-upgrade";
import { requests, currentActivity, putRequest, digest } from "./roll-store";
import { stationaryRules, campMishap, forageMishap } from "./stationary-rules";
import {
  ensureStationaryRequests,
  queueProcedure,
  procedurePool,
  finishStationary,
  closeProcedureParents,
} from "./stationary-procedures";
import type { Session, Quarter } from "../../lib/types";
import { sessionSchema } from "../../lib/validation";
import { sheetFor, applySheet } from "../../lib/character-sheet";
import { siteKey, occupiedCamp, usableCamp } from "../../lib/campsites";
import { momentDistance } from "../../lib/campaign-calendar";
import { resolveNamedDate, sameDay } from "../../lib/calendar";
import { injuryClockFor, injuryProgress } from "../../lib/injury-timeline";
import { derivePool, sprainEvidence } from "./roll-rules";
import { injuryRecordSchema } from "../../lib/injury-schema";
const now = () => new Date().toISOString();
export function writeStationarySession(
  repo: SqliteCampaignRepository,
  id: string,
  s: Session,
) {
  if (!repo.db.isTransaction)
    throw Error("A stationary transaction is required.");
  const r = repo.get(id)!;
  if (simpleMode(repo,id)) establishElapsedWeather(id,r.session,s);
  const next = sessionSchema.parse(s);
  if (digest(r.session) === digest(next)) return;
  const result = repo.db
    .prepare(
      "UPDATE campaigns SET public_state=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?",
    )
    .run(JSON.stringify(next), now(), id, r.revision);
  if (!result.changes)
    throw Error("Campaign changed. Refresh before continuing.");
}
export function enrollActivity(
  repo: SqliteCampaignRepository,
  id: string,
  actor: string,
) {
  const a = currentActivity(repo, id),
    run = testRun(repo, id);
  if (hasCompletion(repo) && a?.status === "planned" && run)
    repo.db
      .prepare(
        "INSERT OR IGNORE INTO phase7_quarter_enrollment VALUES (?,?,?,?,?)",
      )
      .run(
        a.id,
        id,
        run.id,
        actor,
        JSON.stringify({ camp: occupiedCamp(repo.get(id)!.session) }),
      );
}
const value = (s: Session, r: ReturnType<typeof requests>[number]) => {
  const c = s.dice?.find((c) => c.id === r.savedRollId);
  return c?.metadata.utility?.kind === "Custom"
    ? c.metadata.utility.total
    : null;
};
function decision(
  repo: SqliteCampaignRepository,
  activity: string,
  key: string,
) {
  const r = repo.db
    .prepare(
      "SELECT payload_json FROM phase7_quarter_decisions WHERE activity_id=? AND decision_key=?",
    )
    .get(activity, key);
  return r ? JSON.parse(String(r.payload_json)) : null;
}
function effect(
  repo: SqliteCampaignRepository,
  id: string,
  activity: string,
  key: string,
  payload: unknown,
  apply: () => void,
) {
  if (
    repo.db
      .prepare(
        "SELECT 1 FROM phase7_effects WHERE activity_id=? AND effect_key=?",
      )
      .get(activity, key)
  )
    return;
  apply();
  repo.db
    .prepare("INSERT INTO phase7_effects VALUES (?,?,?,?,?,?)")
    .run(
      id,
      testRun(repo, id)!.id,
      activity,
      key,
      JSON.stringify(payload),
      now(),
    );
}
function change(s: Session, char: string, attribute: string, damage: number) {
  const i = s.characters.findIndex((c) => c.id === char),
    sheet = sheetFor(s.characters[i]),
    key = ("attr-" + attribute) as keyof typeof sheet;
  const current = Number(sheet[key]);
  if (!Number.isInteger(current))
    throw Error("Establish actual " + attribute + " before damage.");
  Object.assign(sheet, { [key]: String(Math.max(0, current - damage)) });
  s.characters[i] = applySheet(s.characters[i], sheet);
}
function deplete(s: Session, kind: "food" | "water", char?: string) {
  for (const c of s.characters.filter((c) => !char || c.id === char)) {
    const sheet = sheetFor(c),
      key = ("res-" + kind) as keyof typeof sheet,
      die = String(sheet[key] ?? "None"),
      steps = ["None", "D6", "D8", "D10", "D12"];
    if (!steps.includes(die))
      throw Error("Review the " + kind + " resource die.");
    Object.assign(sheet, { [key]: steps[Math.max(0, steps.indexOf(die) - 1)] });
    s.characters[s.characters.findIndex((x) => x.id === c.id)] = applySheet(
      c,
      sheet,
    );
  }
}
function provision(
  s: Session,
  r: ReturnType<typeof requests>[number],
  hazard: string | null,
  count: number,
) {
  s.activityState ??= {
    settings: {
      checkpoint: "Night",
      effectiveDate: s.campaign.date,
      effectiveQuarter: s.campaign.quarter,
      season: null,
    },
    entries: [],
    provisions: [],
    needs: [],
  };
  for (let n = 0; n < count; n++)
    s.activityState.provisions.push({
      itemId: randomUUID(),
      originEntryId: r.activityId,
      originAssignmentId: r.characterId,
      originRollId: r.savedRollId!,
      ownerId: r.characterId,
      kind: "Vegetables",
      date: s.campaign.date,
      quarter: s.campaign.quarter,
      chefRank: 0,
      hazard,
    });
}
function setCondition(
  repo: SqliteCampaignRepository,
  id: string,
  char: string,
  kind: string,
  data: unknown,
) {
  repo.db
    .prepare(
      "INSERT INTO phase7_conditions VALUES (?,?,?,?,?) ON CONFLICT(campaign_id,run_id,character_id,condition_key) DO UPDATE SET state_json=excluded.state_json",
    )
    .run(id, testRun(repo, id)!.id, char, kind, JSON.stringify(data));
}
function clearCondition(
  repo: SqliteCampaignRepository,
  id: string,
  char: string,
  kind: string,
) {
  repo.db
    .prepare(
      "UPDATE phase7_conditions SET state_json=json_set(state_json,'$.status','cleared') WHERE campaign_id=? AND run_id=? AND character_id=? AND condition_key=?",
    )
    .run(id, testRun(repo, id)!.id, char, kind);
}
export function applyVerifiedStationaryEffects(
  repo: SqliteCampaignRepository,
  id: string,
) {
  if (simpleMode(repo,id)) return;
  const a = currentActivity(repo, id);
  if (!a || !isCompletionActivity(repo, a.id)) return;
  const s = structuredClone(repo.get(id)!.session),
    all = requests(repo, id).filter(
      (r) => r.activityId === a.id && r.status !== "superseded",
    ),
    ev = stationaryRules(repo, id);
  const apply = (key: string, payload: unknown, fn: () => void) =>
    effect(repo, id, a.id, key, payload, fn);
  for (const r of all) {
    if (
      sharedEnabled(repo, id) &&
      r.savedRollId &&
      sharedBaseline(repo, id).includes(r.savedRollId)
    )
      continue;
    if (!r.savedRollId || !r.final) continue;
    const v = value(s, r),
      ok = (r.final.successes ?? 0) > 0;
    if (r.procedure === "camp")
      apply(r.id, { kind: "camp", success: ok, sources: ev.camp }, () => {
        const prior = occupiedCamp(s);
        if (prior) {
          prior.availability = "inactive";
          prior.invalidatedReason =
            "Replaced by the current source-backed camp attempt.";
          prior.revision++;
        }
        s.campsites ??= [];
        s.campsites.push({
          id: randomUUID(),
          campaignId: id,
          partyId: "current-party",
          hex: s.campaign.hex,
          locationKey: siteKey(s),
          locationName: s.campaign.location,
          establishedDate: s.campaign.date,
          establishedQuarter: s.campaign.quarter,
          establishedBy: r.characterId,
          entryId: a.id,
          assignmentId: r.characterId,
          rollId: r.savedRollId,
          establishment: ok ? "verified" : "failed_procedure",
          availability: "active",
          shelter: ok ? "sheltered" : "less_pleasant",
          effects: [],
          sources: ev.camp.map((c) => c.chunkId),
          revision: 1,
          invalidatedReason: null,
          provenance: {
            kind: "activity",
            receiptId: r.id,
            recordedAt: now(),
            reason: ok
              ? "Verified Make Camp success."
              : "Official failed-camp rule: less pleasant site, with hidden mishap.",
          },
          audit: [],
        });
      });
    if (r.procedure === "forage" && ok)
      apply(
        r.id,
        {
          kind: "forage-yield",
          rollId: r.savedRollId,
          characterId: r.characterId,
          target: r.forageTarget,
          successes: r.final.successes,
          source: ev.forage,
        },
        () => {
          if (r.forageTarget === "water") {
            for (const c of s.characters) {
              c.sheet = { ...sheetFor(c), "res-water": "D12" };
            }
          } else {
            const rank = Number(
              s.characters
                .find((c) => c.id === r.characterId)
                ?.sheet?.talents?.find(
                  (t) => t.name?.toLowerCase() === "gatherer",
                )?.rank ?? 0,
            );
            provision(s, r, null, r.final!.successes! * (rank >= 3 ? 2 : 1));
          }
        },
      );
    if (r.procedure === "forage-mishap" && v) {
      if (v === 1)
        apply(
          r.id,
          { kind: "poisonous-vegetables", potency: 3, source: ev.forage },
          () =>
            provision(
              s,
              r,
              "poison:3 — type requires source-specific GM review at consumption",
              1,
            ),
        );
      if (v === 4)
        apply(r.id, { kind: "torn-clothes", source: ev.forage }, () =>
          repo.db
            .prepare(
              "INSERT INTO phase7_conditions VALUES (?,?,?,?,?) ON CONFLICT(campaign_id,run_id,character_id,condition_key) DO UPDATE SET state_json=excluded.state_json",
            )
            .run(
              id,
              testRun(repo, id)!.id,
              r.characterId,
              "torn-clothes",
              JSON.stringify({
                status: "active",
                kind: "torn-clothes",
                sourceRequest: r.id,
              }),
            ),
        );
      if (v === 2)
        apply(
          r.id,
          { kind: "leeches", strengthDamage: 1, source: ev.forage },
          () => change(s, r.characterId, "strength", 1),
        );
    }
    if (r.procedure === "clothes-repair" && ok)
      apply(r.id, { kind: "clothes-repaired", source: ev.forage }, () =>
        repo.db
          .prepare(
            "UPDATE phase7_conditions SET state_json=json_set(state_json,'$.status','cleared') WHERE campaign_id=? AND run_id=? AND character_id=? AND condition_key='torn-clothes'",
          )
          .run(id, testRun(repo, id)!.id, r.characterId),
      );
    if (r.procedure === "leeches-healing" && !ok) {
      const parent = all.find((q) => q.id === r.dependencyId)!;
      apply(
        r.id,
        { kind: "leeches-removed", strengthDamage: 1, source: ev.forage },
        () => change(s, parent.characterId, "strength", 1),
      );
    }
    if (r.procedure === "cold" && !ok)
      apply(
        r.id,
        { kind: "cold", strengthDamage: 1, witsDamage: 1, source: ev.cold },
        () => {
          change(s, r.characterId, "strength", 1);
          change(s, r.characterId, "wits", 1);
          const c = s.characters.find((c) => c.id === r.characterId)!;
          c.sheet = { ...sheetFor(c), "cond-cold": true };
        },
      );
    if (r.procedure === "camp-mishap" && v) {
      const kind = campMishap(v);
      apply(r.id, { kind, source: ev.camp }, () => {
        if (kind === "spoiled-water") deplete(s, "water");
        if (kind === "rotten-food") deplete(s, "food");
        const camp = occupiedCamp(s);
        if (camp && ["bad-campsite", "downpour", "ants"].includes(kind)) {
          camp.effects.push("no_sleep");
          camp.revision++;
        }
        if (kind === "ants")
          for (const c of s.characters) change(s, c.id, "agility", 1);
      });
    }
    if (r.procedure === "camp-target" && v) {
      const parent = all.find((q) => q.id === r.dependencyId),
        mishap = parent ? value(s, parent) : null;
      if (mishap && campMishap(mishap) === "lice")
        apply(r.id, { kind: "lice", source: ev.camp }, () => {
          const target =
            s.characters.length === 1 ? s.characters[0] : s.characters[v - 1];
          if (!target) throw Error("Invalid random lice target.");
          repo.db
            .prepare(
              "INSERT INTO phase7_conditions VALUES (?,?,?,?,?) ON CONFLICT(campaign_id,run_id,character_id,condition_key) DO UPDATE SET state_json=excluded.state_json",
            )
            .run(
              id,
              testRun(repo, id)!.id,
              target.id,
              "lice",
              JSON.stringify({
                kind: "lice",
                status: "active",
                sourceRequest: r.id,
                startedElapsed: s.calendarState?.elapsedQuarters ?? 0,
                nextDamageElapsed: (s.calendarState?.elapsedQuarters ?? 0) + 4,
                source: ev.camp,
              }),
            );
        });
    }
    if (r.procedure === "lice-healing" && ok)
      apply(
        r.id,
        { kind: "lice-treatment", characterId: r.characterId, source: ev.camp },
        () => {
          repo.db
            .prepare(
              "UPDATE phase7_conditions SET state_json=json_set(state_json,'$.status','cleared') WHERE campaign_id=? AND run_id=? AND character_id=? AND condition_key='lice'",
            )
            .run(id, testRun(repo, id)!.id, r.characterId);
        },
      );
    if (r.procedure === "forage-duration" && v)
      apply(
        r.id,
        {
          kind: "sprained-ankle",
          days: v,
          rollId: r.savedRollId,
          sources: sprainEvidence(repo, id),
        },
        () => {
          const c = s.characters.find((c) => c.id === r.characterId)!;
          c.sheet = {
            ...sheetFor(c),
            injuries: [
              ...(c.sheet?.injuries ?? []),
              {
                id: randomUUID(),
                name: "Sprained Ankle — RUN is a slow action",
                sustainedDate: a.clockRef.date,
                sustainedQuarter: a.clockRef.quarter,
                duration: String(v),
                unit: "days",
                permanent: false,
                status: "active",
                source:
                  "Phase 7 " +
                  r.id +
                  "; mishap " +
                  r.dependencyId +
                  "; duration " +
                  r.savedRollId +
                  "; blunt 25–26",
                treatment:
                  "Source-backed injury; attribute recovery does not remove this restriction.",
                recordedAt: now(),
              },
            ],
          };
        },
      );
  }
  writeStationarySession(repo, id, s);
  for (const q of all.filter(
    (q) =>
      q.procedure === "watch" &&
      !q.savedRollId &&
      q.review?.includes("Watch waits for the current"),
  )) {
    try {
      Object.assign(q, derivePool(repo, id, s, q.characterId, q.activity));
      q.status = "awaiting_roll";
      q.revision++;
      putRequest(repo, q);
    } catch {
      /* Wait for the actual camp; do not roll with an invented bonus. */
    }
  }
}
export function quarterView(repo: SqliteCampaignRepository, id: string) {
  if (!hasCompletion(repo)) return null;
  const a = currentActivity(repo, id),
    run = testRun(repo, id)!,
    s = repo.get(id)!.session,
    all = requests(repo, id).filter(
      (r) => r.activityId === a?.id && r.status !== "superseded",
    ),
    blockers: {
      key: string;
      description: string;
      kind: string;
      targetId?: string;
      items?: { id: string; name: string }[];
    }[] = [];
  const add = (key: string, description: string, kind = "procedure") =>
    blockers.push({ key, description, kind });
  if (a && !isCompletionActivity(repo, a.id))
    add(
      "adopt",
      "Review the preserved 7.0B activity before applying its historical saved results.",
      "adopt",
    );
  if (a && isCompletionActivity(repo, a.id)) {
    for (const q of all.filter((q) => q.status !== "resolved"))
      add(
        q.id,
        q.review ?? q.activity + ": " + q.status.replaceAll("_", " "),
        "roll",
      );
    for (const q of all.filter((q) => q.final && q.savedRollId)) {
      const v = value(s, q);
      if (q.procedure === "forage-mishap" && [5, 6].includes(v!)) {
        const kind = forageMishap(v!);
        if (!decision(repo, a.id, q.id))
          add(
            q.id,
            kind === "savage-animal"
              ? "An actual savage animal attacks. Select the animal and resolve its scene in the supported encounter/combat workflow; completion is held."
              : "Persistent animal nuisance: the Table GM must establish its specific non-mechanical scene disposition.",
            kind === "savage-animal" ? "encounter" : "narrative",
          );
      }
      if (q.procedure === "camp-mishap" && v) {
        const kind = campMishap(v);
        if (["fire", "mosquitoes", "savage-animal"].includes(kind))
          add(
            q.id,
            kind === "fire"
              ? "Camp fire: each adventurer faces five Base Dice, Weapon Damage 1, plus MOVE to save gear; an authorized attack/gear scene is required."
              : kind === "mosquitoes"
                ? "Mosquito swarm attacks everyone with four Base Dice against Empathy; resolve the attack scene."
                : "A source-backed savage animal attack is pending.",
            "encounter",
          );
        if (["lost-gear", "broken-gear", "lice"].includes(kind)) {
          const targetRoll = all.find(
            (r) => r.dependencyId === q.id && r.procedure === "camp-target",
          );
          if (targetRoll?.final) {
            const target =
              s.characters.length === 1
                ? s.characters[0]
                : s.characters[value(s, targetRoll)! - 1];
            if (kind !== "lice" && !decision(repo, a.id, q.id)) {
              add(
                q.id,
                kind.replace("-", " ") +
                  ": select the actual item belonging to " +
                  target?.name +
                  ".",
                "gear",
              );
              const b = blockers[blockers.length - 1];
              b.targetId = target?.id;
              b.items = [
                ...(target?.sheet?.gear ?? []).map((x) => ({
                  id: x.itemId ?? "",
                  name: x.item ?? "Unnamed gear",
                })),
                ...(target?.sheet?.weapons ?? []).map((x) => ({
                  id: x.itemId ?? "",
                  name: x.name ?? "Unnamed weapon",
                })),
              ].filter((x) => x.id);
            }
          }
        }
      }
    }
    if (decision(repo, a.id, "encounter")?.disposition === "pending-encounter")
      add(
        "actual-encounter",
        "An actual encounter is pending; resolve its supported workflow before completing.",
        "encounter",
      );
    if (!decision(repo, a.id, "encounter"))
      add(
        "encounter",
        "Establish the stationary encounter disposition. Watch is only a prepared Scouting result.",
        "encounter-disposition",
      );
    const cold = s.characters.filter((c) => c.sheet?.["cond-cold"]);
    for (const c of cold)
      if (
        a.assignments.some(
          (x) =>
            x.characterId === c.id && ["Rest", "Sleep"].includes(x.activity),
        )
      )
        add(
          "warm:" + c.id,
          c.name + " is Cold. Establish actual warmth before recovery.",
          "warmth",
        );
    if (a.clockRef.quarter === "Night" && !decision(repo, a.id, "daily-needs"))
      add(
        "daily-needs",
        "Review daily Food and Water before the Night-to-Morning transition.",
        "daily-needs",
      );
    for (const assign of a.assignments)
      if (
        !["Make Camp", "Forage", "Keep Watch", "Rest", "Sleep"].includes(
          assign.activity,
        )
      )
        add(
          "unsupported:" + assign.characterId,
          assign.activity +
            " requires its own supported stationary procedure; no generic success is assumed.",
        );
  }
  if (a)
    for (const row of repo.db
      .prepare(
        "SELECT character_id,state_json FROM phase7_conditions WHERE campaign_id=? AND run_id=? AND condition_key IN ('hunger','thirst')",
      )
      .all(id, run.id)) {
      const cond = JSON.parse(String(row.state_json));
      if (
        cond.status === "active" &&
        cond.deathAt !== undefined &&
        (s.calendarState?.elapsedQuarters ?? 0) + 1 >= cond.deathAt
      ) {
        const resource = cond.kind === "thirst" ? "water" : "food",
          needs = decision(repo, a.id, "daily-needs"),
          supplied =
            all.some(
              (q) =>
                q.characterId === row.character_id &&
                q.procedure === "daily-" + resource &&
                q.status === "resolved",
            ) ||
            (resource === "food" &&
              needs?.allocations?.some(
                (x: { characterId: string }) =>
                  x.characterId === row.character_id,
              ));
        if (!supplied)
          add(
            "deadline:" + row.character_id,
            "A source-backed " +
              cond.kind +
              " fatal deadline is due. Supply the actual need or resolve its authorized fate procedure; time cannot pass over it silently.",
            "fate",
          );
      }
    }
  if (sharedEnabled(repo, id) && a) {
    const accepted = decision(repo, a.id, "shared-adjudication");
    const meaningful = blockers.filter((b) => {
      if(b.kind==='warmth'||b.kind==='fate')return true;
      if (
        b.kind === "encounter-disposition" ||
        b.kind === "daily-needs" ||
        b.kind === "adopt"
      )
        return false;
      const request = all.find((q) => q.id === b.key);
      if (
        request?.procedure === 'cold' ||
        request?.status === "awaiting_push_decision" ||
        request?.status === "awaiting_talent_decision"
      )
        return true;
      return !accepted;
    });
    blockers.splice(0, blockers.length, ...meaningful);
    if (
      a.assignments.some((x) => x.activity === "Sleep") &&
      !occupiedCamp(s) &&
      !accepted
    )
      add(
        "sleep-shelter",
        "Where will the party sleep? Establish actual shelter or accept a Table GM sleep adjudication.",
        "narrative",
      );
    if (sharedNeedsDue(s))
      for (const need of sharedNeeds(repo, id, run.id))
        add(
          "need:" + need.characterId + ":" + need.resource,
          need.name +
            " needs " +
            need.resource +
            ". Roll the resource die on the sheet, share an actual provision, or explicitly record an unmet need.",
          "shared-need",
        );
  }
  const last = repo.db
    .prepare(
      "SELECT * FROM phase7_completions WHERE campaign_id=? AND run_id=? ORDER BY rowid DESC LIMIT 1",
    )
    .get(id, run.id);
  let encounterSourceId: string | null = null;
  try {
    encounterSourceId = stationaryRules(repo, id).forage.chunkId;
  } catch {
    /* Restore source evidence through the Rules Library. */
  }
  return {
    encounterSourceId,
    conditions: repo.db
      .prepare(
        "SELECT character_id,condition_key,state_json FROM phase7_conditions WHERE campaign_id=? AND run_id=? AND json_extract(state_json,'$.status')='active'",
      )
      .all(id, run.id)
      .map((row) => ({
        characterId: String(row.character_id),
        kind: String(row.condition_key),
        details: JSON.parse(String(row.state_json)),
      })),
    enabled: true,
    activityId: a?.id ?? null,
    adopted: !!a && isCompletionActivity(repo, a.id),
    ready: !!a && blockers.length === 0,
    blockers,
    autoComplete: !!repo.db
      .prepare(
        "SELECT auto_complete FROM phase7_quarter_settings WHERE campaign_id=?",
      )
      .get(id)?.auto_complete,
    last: last
      ? {
          id: String(last.id),
          packet: JSON.parse(String(last.packet_json)),
          narration: repo.db
            .prepare(
              "SELECT * FROM phase7_transition_narrations WHERE completion_id=?",
            )
            .get(last.id),
        }
      : null,
  };
}
const envelope = {
  campaignId: z.string().uuid(),
  actorId: z.string().min(1),
  runId: z.string().uuid(),
  operationId: z.string().uuid(),
  activityId: z.string().uuid().nullable(),
  revision: z.number().int().positive(),
};
export const quarterCommandSchema = z.discriminatedUnion("operation", [
  z.object({ ...envelope, operation: z.enum(["adopt", "complete"]) }).strict(),
  z
    .object({
      ...envelope,
      operation: z.literal("automatic"),
      enabled: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...envelope,
      operation: z.literal("encounter"),
      disposition: z.enum([
        "synthetic-waiver",
        "reviewed-no-encounter",
        "pending-encounter",
      ]),
      reason: z.string().trim().min(12).max(1200),
      rollId: z.string().uuid().optional(),
      sourceId: z.string().optional(),
    })
    .strict(),
  z
    .object({
      ...envelope,
      operation: z.literal("narrative"),
      checkpointId: z.string().uuid(),
      reason: z.string().trim().min(12).max(1200),
    })
    .strict(),
  z
    .object({
      ...envelope,
      operation: z.literal("warmth"),
      characterId: z.string(),
      reason: z.string().trim().min(12).max(1200),
    })
    .strict(),
  z
    .object({
      ...envelope,
      operation: z.literal("healer"),
      requestId: z.string().uuid(),
      characterId: z.string(),
    })
    .strict(),
  z
    .object({
      ...envelope,
      operation: z.enum(["decline-repair", "defer-treatment"]),
      requestId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      ...envelope,
      operation: z.literal("daily-needs"),
      allocations: z
        .array(
          z
            .object({ characterId: z.string(), itemId: z.string().uuid() })
            .strict(),
        )
        .max(20)
        .default([]),
      unmet: z
        .array(
          z
            .object({
              characterId: z.string(),
              resource: z.enum(["food", "water"]),
            })
            .strict(),
        )
        .max(40)
        .default([]),
    })
    .strict(),
  z
    .object({
      ...envelope,
      operation: z.literal("gear"),
      checkpointId: z.string().uuid(),
      itemId: z.string().uuid().nullable(),
      found: z.boolean(),
    })
    .strict(),
]);
export function executeQuarter(
  repo: SqliteCampaignRepository,
  raw: unknown,
  principal: CharacterPrincipal | null,
  file?: string,
) {
  const c = quarterCommandSchema.parse(raw),
    p = requireProfile(repo, file);
  rejectProcedural(repo,c.campaignId);
  requireCharacterAccess(principal, c.campaignId, c.actorId);
  if (
    p.campaignId !== c.campaignId ||
    !tableGM(repo, c.campaignId, principal).isTableGM
  )
    throw Error(
      "Actual authenticated Table GM authority is required for party-wide completion and dispositions.",
    );
  if (!hasCompletion(repo))
    throw Error("Run the explicit Phase 7.0C profile upgrade first.");
  const db = repo.db;
  db.exec("BEGIN IMMEDIATE");
  try {
    assertRun(repo, c.campaignId, c.runId);
    const fp = digest({ c, player: principal!.playerId }),
      old = db
        .prepare(
          "SELECT * FROM phase7_quarter_commands WHERE campaign_id=? AND operation_id=?",
        )
        .get(c.campaignId, c.operationId);
    if (old) {
      if (old.fingerprint !== fp)
        throw Error("Quarter operation ID was reused.");
      db.exec("COMMIT");
      return {
        ...JSON.parse(String(old.result_json)),
        replayed: true,
        view: quarterView(repo, c.campaignId),
      };
    }
    const r = repo.get(c.campaignId)!,
      a = currentActivity(repo, c.campaignId);
    if (r.revision !== c.revision || (a?.id ?? null) !== c.activityId)
      throw Error(
        "The campaign or activity changed. Refresh before continuing.",
      );
    if (c.operation === "automatic") {
      db.prepare(
        "UPDATE phase7_quarter_settings SET auto_complete=?,authorized_by=? WHERE campaign_id=?",
      ).run(c.enabled ? 1 : 0, principal!.playerId, r.id);
    } else {
      if (!a) throw Error("Declare the current activity first.");
      const clock = {
        date: r.session.campaign.date,
        quarter: r.session.campaign.quarter,
        hex: r.session.campaign.hex,
        elapsedQuarters: r.session.calendarState?.elapsedQuarters ?? null,
      };
      if (digest(clock) !== digest(a.clockRef))
        throw Error("This activity belongs to another clock.");
      const saveDecision = (key: string, payload: unknown) =>
        db
          .prepare(
            "INSERT INTO phase7_quarter_decisions VALUES (?,?,?,?,?,?,?) ON CONFLICT(activity_id,decision_key) DO UPDATE SET payload_json=excluded.payload_json,actor_id=excluded.actor_id,created_at=excluded.created_at",
          )
          .run(
            r.id,
            c.runId,
            a.id,
            key,
            JSON.stringify(payload),
            principal!.playerId,
            now(),
          );
      if (c.operation === "adopt") {
        enrollActivity(repo, r.id, principal!.playerId);
        for (const q of requests(repo, r.id).filter(
          (q) =>
            q.activityId === a.id && q.savedRollId && q.status !== "superseded",
        )) {
          const card = r.session.dice?.find((d) => d.id === q.savedRollId);
          if (!card || !q.final) continue;
          if (
            ["awaiting_push_decision", "awaiting_talent_decision"].includes(
              q.status,
            )
          )
            continue;
          q.status = "resolved";
          q.review = null;
          q.final.pending = [];
          finishStationary(repo, q, card, r.session, q.final.successes ?? 0);
          q.revision++;
          putRequest(repo, q);
        }
        ensureStationaryRequests(repo, r.id);
        applyVerifiedStationaryEffects(repo, r.id);
      } else {
        if (!isCompletionActivity(repo, a.id))
          throw Error(
            "Review and adopt the preserved saved activity before its effects can be applied.",
          );
        if (c.operation === "encounter") {
          if (c.disposition === "synthetic-waiver" && p.purpose !== "synthetic")
            throw Error("Encounter waivers are synthetic-only.");
          if (c.disposition === "reviewed-no-encounter") {
            const card = r.session.dice?.find(
              (d) => d.id === c.rollId && d.phase7?.activityId === a.id,
            );
            const source = stationaryRules(repo, r.id);
            if (
              !card?.metadata.utility ||
              card.phase7?.requestId !== null ||
              c.sourceId !== source.forage.chunkId
            )
              throw Error(
                "A saved current-activity procedure roll and original encounter-frequency source are required for reviewed external evidence.",
              );
          }
          saveDecision("encounter", { ...c, actor: principal!.playerId });
        }
        if (c.operation === "narrative") {
          const q = requests(repo, r.id).find(
            (q) => q.id === c.checkpointId && q.activityId === a.id,
          );
          if (
            !q ||
            q.procedure !== "forage-mishap" ||
            value(r.session, q) !== 6
          )
            throw Error(
              "Only the specific persistent-animal narrative checkpoint can use this disposition. Attacks cannot be waived here.",
            );
          saveDecision(q.id, {
            kind: "persistent-animal-narrative",
            reason: c.reason,
          });
        }
        if (c.operation === "warmth") {
          if (!r.session.characters.some((ch) => ch.id === c.characterId))
            throw Error("Unknown character.");
          if (!usableCamp(r.session))
            throw Error(
              "Establish actual fire/shelter/warmth first; a source-backed usable camp is required.",
            );
          const s = structuredClone(r.session),
            ch = s.characters.find((ch) => ch.id === c.characterId)!;
          ch.sheet = { ...sheetFor(ch), "cond-cold": false };
          saveDecision("warm:" + ch.id, { reason: c.reason });
          effect(
            repo,
            r.id,
            a.id,
            "warmth:" + ch.id,
            {
              kind: "warmth-confirmed",
              characterId: ch.id,
              reason: c.reason,
              source: stationaryRules(repo, r.id).cold,
            },
            () => {},
          );
          writeStationarySession(repo, r.id, s);
        }
        if (c.operation === "healer") {
          const q = requests(repo, r.id).find(
            (q) =>
              q.id === c.requestId &&
              q.activityId === a.id &&
              ["leeches-healing", "lice-healing"].includes(q.procedure),
          );
          if (!q || q.savedRollId)
            throw Error("Choose an unrolled healing request.");
          q.characterId = c.characterId;
          q.expression = procedurePool(r.session, c.characterId, q.procedure);
          q.revision++;
          putRequest(repo, q);
        }
        if (
          c.operation === "decline-repair" ||
          c.operation === "defer-treatment"
        ) {
          const procedure =
              c.operation === "decline-repair"
                ? "clothes-repair"
                : "lice-healing",
            q = requests(repo, r.id).find(
              (q) =>
                q.id === c.requestId &&
                q.activityId === a.id &&
                q.procedure === procedure,
            );
          if (!q || q.savedRollId)
            throw Error(
              "Only the unrolled optional repair/treatment may be deferred.",
            );
          q.status = "resolved";
          q.final = {
            outcome: "determined",
            successes: null,
            summary:
              c.operation === "decline-repair"
                ? "Repair was not attempted; the clothes remain torn."
                : "Lice treatment was deferred; sleep restriction and daily damage remain active.",
            pending: [],
          };
          q.revision++;
          q.audit.push({
            operationId: c.operationId,
            actorId: principal!.playerId,
            action: c.operation,
            reason: "Explicit choice; no success or cure was awarded.",
            at: now(),
          });
          putRequest(repo, q);
          closeProcedureParents(repo, q);
          saveDecision(c.operation + ":" + q.id, {
            procedure,
            decision: c.operation,
          });
        }
        if (c.operation === "daily-needs") {
          const ev = stationaryRules(repo, r.id);
          if (a.clockRef.quarter !== "Night")
            throw Error("Daily checkpoint is not due.");
          if (
            new Set(c.allocations.map((x) => x.itemId)).size !==
              c.allocations.length ||
            new Set(c.allocations.map((x) => x.characterId)).size !==
              c.allocations.length
          )
            throw Error("Allocate each actual food unit and character once.");
          for (const allocation of c.allocations) {
            if (
              !r.session.characters.some(
                (ch) => ch.id === allocation.characterId,
              )
            )
              throw Error("Unknown provision recipient.");
            const provision = r.session.activityState?.provisions.find(
                (x) => x.itemId === allocation.itemId,
              ),
              age = provision
                ? momentDistance(
                    { date: provision.date, quarter: provision.quarter },
                    r.session.campaign,
                    r.session.environment?.calendar,
                  )
                : null;
            if (
              !provision ||
              !["Vegetables", "Food"].includes(provision.kind) ||
              age === null ||
              age < 0 ||
              (provision.kind !== "Food" && age >= 4)
            )
              throw Error(
                "Choose a recorded fresh provision; raw vegetables expire after four quarters.",
              );
            if (provision.hazard)
              throw Error(
                "This provision has a specific Potency 3 poison checkpoint. Establish the poison type and opposed ENDURANCE procedure before consumption; no harmless meal is assumed.",
              );
          }
          for (const ch of r.session.characters)
            for (const kind of ["food", "water"] as const) {
              if(sharedEnabled(repo,r.id)&&sharedSatisfied(repo,r.id,testRun(repo,r.id)!.id,ch.id,kind))continue;
              if (
                (kind === "food" &&
                  c.allocations.some((x) => x.characterId === ch.id)) ||
                c.unmet.some(
                  (x) => x.characterId === ch.id && x.resource === kind,
                )
              )
                continue;
              const die = String(
                ch.sheet?.[("res-" + kind) as "res-food"] ?? "None",
              );
              if (!["D6", "D8", "D10", "D12"].includes(die))
                throw Error(
                  ch.name +
                    " has no " +
                    kind +
                    " resource die. Choose an actual provision or explicitly record the unmet need.",
                );
              queueProcedure(
                repo,
                r.id,
                a.id,
                ch.id,
                kind === "food" ? "daily-food" : "daily-water",
                { kind: "dice", expression: die },
                [ev.conditions],
              );
            }
          saveDecision("daily-needs", {
            kind: "daily-needs-authorized",
            allocations: c.allocations,
            unmet: c.unmet,
          });
        }
        if (c.operation === "gear") {
          const q = requests(repo, r.id).find(
            (q) =>
              q.id === c.checkpointId &&
              q.activityId === a.id &&
              q.procedure === "camp-mishap",
          );
          if (!q) throw Error("Select the actual camp mishap.");
          const kind = campMishap(value(r.session, q)!);
          if (!["lost-gear", "broken-gear"].includes(kind))
            throw Error("This result does not authorize gear changes.");
          const targetRoll = requests(repo, r.id).find(
              (x) => x.dependencyId === q.id && x.procedure === "camp-target",
            ),
            target = targetRoll
              ? r.session.characters.length === 1
                ? r.session.characters[0]
                : r.session.characters[value(r.session, targetRoll)! - 1]
              : null;
          if (!target) throw Error("Complete the random target roll first.");
          const s = structuredClone(r.session),
            ch = s.characters.find((x) => x.id === target.id)!,
            sheet = sheetFor(ch),
            weapon = sheet.weapons?.find((x) => x.itemId === c.itemId),
            item = sheet.gear?.find((x) => x.itemId === c.itemId) ?? weapon;
          if (!item) {
            if (
              c.itemId === null &&
              !(sheet.gear?.length || sheet.weapons?.length)
            ) {
              saveDecision(q.id, {
                kind,
                targetId: ch.id,
                noEligibleGear: true,
                reason:
                  "The actual selected character has no gear or weapons to lose/break. No item was invented.",
              });
            } else
              throw Error(
                "Choose an actual stable-ID item on the selected character.",
              );
          }
          if (!item) {
            /* Explicit reviewed empty inventory disposition above. */
          } else {
            if (!c.found) {
              if (kind === "lost-gear") {
                sheet.gear = sheet.gear?.filter((x) => x.itemId !== c.itemId);
                sheet.weapons = sheet.weapons?.filter(
                  (x) => x.itemId !== c.itemId,
                );
              } else if (weapon) {
                weapon.current = "0";
                weapon.feat =
                  (weapon.feat ?? "") + " [Broken: requires CRAFTING repair]";
              } else {
                const gear = sheet.gear!.find((x) => x.itemId === c.itemId)!;
                gear.notes =
                  (gear.notes ?? "") + " [Broken: requires CRAFTING repair]";
              }
              ch.sheet = sheet;
              writeStationarySession(repo, r.id, s);
            }
            saveDecision(q.id, {
              kind,
              itemId: c.itemId,
              found: c.found,
              targetId: ch.id,
            });
          }
        }
      }
    }
    applyVerifiedStationaryEffects(repo, c.campaignId);
    const result =
      c.operation === "complete"
        ? commitQuarter(repo, c.campaignId, principal!.playerId)
        : (attemptAutomatic(repo, c.campaignId) ?? { completed: false });
    if (repo.get(c.campaignId)!.revision === r.revision)
      db.prepare(
        "UPDATE campaigns SET revision=revision+1,updated_at=? WHERE id=? AND revision=?",
      ).run(now(), r.id, r.revision);
    db.prepare("INSERT INTO phase7_quarter_commands VALUES (?,?,?,?)").run(
      c.campaignId,
      c.operationId,
      fp,
      JSON.stringify(result),
    );
    db.exec("COMMIT");
    return {
      ...result,
      replayed: false,
      view: quarterView(repo, c.campaignId),
    };
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}
export function commitQuarter(
  repo: SqliteCampaignRepository,
  id: string,
  actor: string,
) {
  rejectProcedural(repo,id);
  const view = quarterView(repo, id)!;
  if (!view.ready)
    throw Error(
      "Quarter remains open: " +
        view.blockers.map((b) => b.description).join(" "),
    );
  const a = currentActivity(repo, id)!,
    r = repo.get(id)!,
    s = structuredClone(r.session),
    all = requests(repo, id).filter(
      (q) =>
        q.activityId === a.id &&
        q.status !== "superseded" &&
        (!sharedEnabled(repo, id) || !q.procedure.startsWith("daily-")),
    );
  const encounter =
    decision(repo, a.id, "encounter") ??
    (sharedEnabled(repo, id)
      ? { disposition: "no encounter declared; no random check claimed" }
      : null);
  if (
    encounter.disposition === "pending-encounter" &&
    !(sharedEnabled(repo, id) && decision(repo, a.id, "shared-adjudication"))
  )
    throw Error("An actual encounter is pending. The quarter cannot complete.");
  const initialContext = JSON.parse(
    String(
      repo.db
        .prepare(
          "SELECT context_json FROM phase7_quarter_enrollment WHERE activity_id=?",
        )
        .get(a.id)!.context_json,
    ),
  );
  const receiptId = randomUUID(),
    run = testRun(repo, id)!;
  let recovery;
  try {
    recovery = stationaryRules(repo, id).recovery;
  } catch (e) {
    if (!sharedEnabled(repo, id)) throw e;
    recovery = null;
  }
  for (const q of all.filter(
    (q) => q.procedure === "daily-food" || q.procedure === "daily-water",
  )) {
    if (!q.savedRollId || q.status !== "resolved")
      throw Error("Complete daily needs dice first.");
    const kind = q.procedure === "daily-food" ? "food" : "water";
    if (
      q.expression?.kind !== "dice" ||
      q.expression.expression !==
        String(
          s.characters.find((c) => c.id === q.characterId)?.sheet?.[
            ("res-" + kind) as "res-food"
          ],
        )
    )
      throw Error(
        "The " +
          kind +
          " resource die changed after its roll. Review this exact request before consumption.",
      );
    effect(
      repo,
      id,
      a.id,
      q.id,
      { kind: "daily-" + kind, rollId: q.savedRollId },
      () => {
        if (value(s, q)! <= 2) deplete(s, kind, q.characterId);
        const ch = s.characters.find((c) => c.id === q.characterId)!;
        ch.sheet = {
          ...sheetFor(ch),
          [kind === "food" ? "cond-hungry" : "cond-thirsty"]: false,
        };
      },
    );
  }
  for (const q of all.filter(
    (q) => q.procedure === "daily-food" || q.procedure === "daily-water",
  ))
    clearCondition(
      repo,
      id,
      q.characterId,
      q.procedure === "daily-food" ? "hunger" : "thirst",
    );
  const needs = decision(repo, a.id, "daily-needs");
  for (const allocation of needs?.allocations ?? []) {
    const index =
      s.activityState?.provisions.findIndex(
        (p) => p.itemId === allocation.itemId,
      ) ?? -1;
    if (index < 0)
      throw Error("Allocated daily provision is no longer available.");
    s.activityState!.provisions.splice(index, 1);
    const ch = s.characters.find((c) => c.id === allocation.characterId)!;
    ch.sheet = { ...sheetFor(ch), "cond-hungry": false };
    clearCondition(repo, id, ch.id, "hunger");
    effect(
      repo,
      id,
      a.id,
      "meal:" + ch.id,
      {
        kind: "provision-consumed",
        itemId: allocation.itemId,
        characterId: ch.id,
      },
      () => {},
    );
  }
  for (const unmet of needs?.unmet ?? []) {
    const ch = s.characters.find((c) => c.id === unmet.characterId);
    if (!ch) throw Error("Unknown daily need recipient.");
    ch.sheet = {
      ...sheetFor(ch),
      [unmet.resource === "food" ? "cond-hungry" : "cond-thirsty"]: true,
    };
    const elapsed = s.calendarState?.elapsedQuarters ?? 0,
      kind = unmet.resource === "food" ? "hunger" : "thirst",
      prior = repo.db
        .prepare(
          "SELECT state_json FROM phase7_conditions WHERE campaign_id=? AND run_id=? AND character_id=? AND condition_key=?",
        )
        .get(id, run.id, ch.id, kind),
      old = prior ? JSON.parse(String(prior.state_json)) : null;
    const condition =
      old?.status === "active"
        ? old
        : {
            kind,
            status: "active",
            startedElapsed: elapsed,
            nextDamageElapsed: elapsed + (kind === "hunger" ? 28 : 4),
          };
    if (unmet.resource === "water") {
      change(s, ch.id, "strength", 1);
      change(s, ch.id, "agility", 1);
      if (
        ["strength", "agility"].some(
          (a) =>
            Number(
              s.characters.find((c) => c.id === ch.id)!.sheet?.[
                ("attr-" + a) as "attr-strength"
              ],
            ) === 0,
        )
      )
        condition.deathAt ??= elapsed + 4;
    }
    setCondition(repo, id, ch.id, kind, condition);
    effect(
      repo,
      id,
      a.id,
      "unmet:" + ch.id + ":" + unmet.resource,
      { kind: "unmet-daily-need", ...unmet },
      () => {},
    );
  }
  for (const assignment of a.assignments.filter((x) =>
    ["Rest", "Sleep"].includes(x.activity),
  )) {
    if (!recovery) continue;
    const ch = s.characters.find((c) => c.id === assignment.characterId)!,
      sheet = sheetFor(ch),
      wasSleepy = !!sheet["cond-sleepy"],
      bare = all.find(
        (q) => q.characterId === ch.id && q.procedure === "bare-sleep",
      );
    const lice = repo.db
      .prepare(
        "SELECT 1 FROM phase7_conditions WHERE campaign_id=? AND run_id=? AND character_id=? AND condition_key='lice' AND json_extract(state_json,'$.status')='active'",
      )
      .get(id, run.id, ch.id);
    const sleepAllowed =
      assignment.activity !== "Sleep" ||
      (!lice &&
        !initialContext.camp?.effects?.includes("no_sleep") &&
        !occupiedCamp(s)?.effects.includes("no_sleep") &&
        (!bare || (bare.final?.successes ?? 0) > 0));
    if (!sleepAllowed) continue;
    if (assignment.activity === "Sleep") {
      sheet["cond-sleepy"] = false;
      effect(
        repo,
        id,
        a.id,
        "sleep:" + ch.id,
        { kind: "sleep-completed", characterId: ch.id, date: a.clockRef.date },
        () => {},
      );
    }
    for (const attr of ["strength", "agility", "wits", "empathy"] as const) {
      const key = ("attr-" + attr) as keyof typeof sheet,
        max = Number(
          sheet[("attr-" + attr + "-regular") as keyof typeof sheet],
        ),
        current = Number(sheet[key]);
      if (current === 0) {
        if (
          attr === "wits" &&
          assignment.activity === "Sleep" &&
          wasSleepy &&
          !sheet["cond-cold"] &&
          !sheet["cond-thirsty"]
        ) {
          Object.assign(sheet, { [key]: "1" });
          continue;
        }
        const q = all.find(
          (q) => q.characterId === ch.id && q.procedure === "recovery-" + attr,
        );
        if (
          q?.status === "resolved" &&
          !sheet["cond-thirsty"] &&
          !(attr === "strength" && sheet["cond-hungry"]) &&
          !(sheet["cond-cold"] && ["strength", "wits"].includes(attr)) &&
          !(attr === "wits" && sheet["cond-sleepy"])
        )
          Object.assign(sheet, { [key]: "1" });
        continue;
      }
      if (
        sheet["cond-thirsty"] ||
        (sheet["cond-cold"] && ["strength", "wits"].includes(attr)) ||
        (attr === "strength" && sheet["cond-hungry"]) ||
        (attr === "wits" && sheet["cond-sleepy"])
      )
        continue;
      if (!Number.isInteger(max) || max < current)
        throw Error("Establish the regular " + attr + " before recovery.");
      Object.assign(sheet, { [key]: String(max) });
    }
    s.characters[s.characters.findIndex((c) => c.id === ch.id)] = applySheet(
      ch,
      sheet,
    );
    effect(
      repo,
      id,
      a.id,
      "recovery:" + ch.id,
      { kind: assignment.activity, source: recovery },
      () => {},
    );
  }
  if (
    a.clockRef.quarter === "Night" &&
    (s.calendarState?.elapsedQuarters ?? 0) >= 3
  )
    for (const ch of s.characters) {
      const slept = repo.db
        .prepare(
          "SELECT 1 FROM phase7_effects WHERE campaign_id=? AND run_id=? AND json_extract(payload_json,'$.kind')='sleep-completed' AND json_extract(payload_json,'$.characterId')=? AND json_extract(payload_json,'$.date')=?",
        )
        .get(id, run.id, ch.id, a.clockRef.date);
      if (!slept) {
        ch.sheet = { ...sheetFor(ch), "cond-sleepy": true };
        change(s, ch.id, "wits", 1);
      }
    }
  const quarters: Quarter[] = ["Morning", "Day", "Evening", "Night"],
    next = quarters[(quarters.indexOf(s.campaign.quarter) + 1) % 4],
    date =
      next === "Morning"
        ? resolveNamedDate(s.campaign.date, s.environment?.calendar, 1)
        : s.campaign.date;
  if (!date)
    throw Error("Review the calendar boundary before advancing this day.");
  const from = {
    date: s.campaign.date,
    quarter: s.campaign.quarter,
    hex: s.campaign.hex,
  };
  s.calendarState ??= {
    anchorDate: s.campaign.date,
    anchorQuarter: s.campaign.quarter,
    elapsedQuarters: 0,
  };
  s.calendarState.elapsedQuarters++;
  for (const row of repo.db
    .prepare(
      "SELECT * FROM phase7_conditions WHERE campaign_id=? AND run_id=? AND condition_key='hunger'",
    )
    .all(id, run.id)) {
    const cond = JSON.parse(String(row.state_json));
    if (
      cond.status === "active" &&
      s.calendarState.elapsedQuarters >= cond.nextDamageElapsed
    ) {
      change(s, String(row.character_id), "strength", 1);
      cond.nextDamageElapsed += 28;
      if (
        Number(
          s.characters.find((c) => c.id === row.character_id)?.sheet?.[
            "attr-strength"
          ],
        ) === 0
      )
        cond.deathAt ??= s.calendarState.elapsedQuarters + 28;
      setCondition(repo, id, String(row.character_id), "hunger", cond);
    }
  }

  for (const row of repo.db
    .prepare(
      "SELECT * FROM phase7_conditions WHERE campaign_id=? AND run_id=? AND condition_key='lice'",
    )
    .all(id, run.id)) {
    const condition = JSON.parse(String(row.state_json));
    if (
      condition.status === "active" &&
      s.calendarState.elapsedQuarters >= condition.nextDamageElapsed
    ) {
      change(s, String(row.character_id), "agility", 1);
      condition.nextDamageElapsed += 4;
      repo.db
        .prepare(
          "UPDATE phase7_conditions SET state_json=? WHERE campaign_id=? AND run_id=? AND character_id=? AND condition_key=?",
        )
        .run(
          JSON.stringify(condition),
          id,
          run.id,
          String(row.character_id),
          "lice",
        );
    }
  }

  s.campaign.quarter = next;
  s.campaign.date = date;
  if (next === "Morning" && s.environment)
    s.environment.weatherStatus = "pending";
  const effects = repo.db
    .prepare("SELECT payload_json FROM phase7_effects WHERE activity_id=?")
    .all(a.id)
    .map((x) => JSON.parse(String(x.payload_json)));
  if (sharedEnabled(repo, id))
    effects.push({
      kind: "shared-supplies",
      results: repo.db
        .prepare(
          "SELECT character_id,resource,receipt_id,details FROM phase7_shared_consumption WHERE campaign_id=? AND run_id=? AND date=?",
        )
        .all(id, run.id, from.date)
        .map((x) => ({ ...x, details: JSON.parse(String(x.details)) })),
    });
  const packet = {
    id: receiptId,
    activityId: a.id,
    runId: run.id,
    from,
    to: { date, quarter: next, hex: s.campaign.hex },
    location: s.campaign.location,
    weather: s.campaign.weather,
    assignments: a.assignments,
    rolls: all.map((q) => ({
      characterId: q.characterId,
      procedure: q.procedure,
      scopedModifiers: q.scopedModifiers,
      raw: q.raw,
      final: q.final,
      interventions: q.interventions,
      savedRollId: q.savedRollId,
    })),
    effects,
    characterChanges: s.characters.map((ch) => ({
      id: ch.id,
      name: ch.name,
      before: mechanicalFields(
        r.session.characters.find((x) => x.id === ch.id)?.sheet,
      ),
      after: mechanicalFields(ch.sheet),
    })),
    campsite: occupiedCamp(s),
    injuries: s.characters.map((c) => ({
      id: c.id,
      injuries: c.sheet?.injuries ?? [],
    })),
    encounter,
    scope: "committed-stationary-quarter",
    committed: true,
  };
  const summaries = a.assignments.map((assignment) => {
    const name = s.characters.find(
        (c) => c.id === assignment.characterId,
      )!.name,
      root = all.find(
        (q) =>
          q.characterId === assignment.characterId &&
          q.procedure ===
            (
              {
                "Make Camp": "camp",
                Forage: "forage",
                "Keep Watch": "watch",
              } as Record<string, string>
            )[assignment.activity],
      );
    if (sharedEnabled(repo, id) && decision(repo, a.id, "shared-adjudication"))
      return (
        name +
        " — " +
        assignment.activity +
        ": Table GM adjudication: " +
        decision(repo, a.id, "shared-adjudication").reason
      );
    if (assignment.activity === "Make Camp")
      return (
        name +
        (root?.final?.outcome === "success"
          ? " established a sheltered campsite."
          : " established the officially less pleasant campsite; its rolled mishap was handled.")
      );
    if (assignment.activity === "Forage") {
      if (root?.final?.outcome === "success")
        return (
          name +
          (root.forageTarget === "water"
            ? " found water; the recorded skins were filled."
            : " returned with the verified vegetable yield.")
        );
      const poison = all.some(
        (q) =>
          q.characterId === assignment.characterId &&
          q.procedure === "forage-mishap" &&
          value(r.session, q) === 1,
      );
      return (
        name +
        (poison
          ? " found one unit of vegetables under the rolled mishap."
          : " failed to find provisions; the printed mishap procedure was resolved.")
      );
    }
    if (assignment.activity === "Keep Watch")
      return (
        name +
        " kept watch; the prepared Scouting result did not itself determine an encounter."
      );
    return (
      name +
      " completed the recorded " +
      assignment.activity.toLowerCase() +
      " attempt; recovery follows the recorded conditions."
    );
  });
  const text = `${from.quarter} is complete. The campaign is now at ${date}, ${next}, ${s.campaign.location}. ${summaries.join(" ")} ${encounter.disposition === "synthetic-waiver" ? "The encounter check was explicitly waived for this synthetic test; no encounter check result was invented." : ""}`;
  s.journal.push({
    id: receiptId,
    title: from.quarter + " completed — " + from.date,
    text,
  });
  s.messages.push({
    id: receiptId,
    role: "gm",
    author: "Game Master",
    text,
    provider: "application",
  });
  writeStationarySession(repo, id, s);
  repo.db
    .prepare("INSERT INTO phase7_completions VALUES (?,?,?,?,?,?,?)")
    .run(receiptId, id, run.id, a.id, JSON.stringify(packet), actor, now());
  repo.db
    .prepare("INSERT INTO phase7_transition_narrations VALUES (?,?,?,0)")
    .run(receiptId, "pending", text);
  repo.db
    .prepare(
      "UPDATE phase7_campaigns SET current_activity_id=NULL WHERE campaign_id=?",
    )
    .run(id);
  repo.db
    .prepare("INSERT INTO phase7_events VALUES (?,?,?,?,?,?,?)")
    .run(
      receiptId,
      id,
      a.id,
      "quarter_completed",
      JSON.stringify({ text, receiptId, from, to: packet.to }),
      actor,
      now(),
    );
  return { completed: true, completionId: receiptId, text };
}

export function attemptAutomatic(repo: SqliteCampaignRepository, id: string) {
  if (simpleMode(repo,id)) return null;
  if (!hasCompletion(repo)) return null;
  const pref = repo.db
    .prepare("SELECT * FROM phase7_quarter_settings WHERE campaign_id=?")
    .get(id);
  if (!pref?.auto_complete || !pref.authorized_by) return null;
  const gm =
    repo.db
      .prepare("SELECT player_id FROM table_gm_settings WHERE campaign_id=?")
      .get(id)?.player_id ?? "trusted-local";
  if (pref.authorized_by !== gm || !quarterView(repo, id)?.ready) return null;
  repo.db.exec("SAVEPOINT phase7_automatic_completion");
  try {
    const result = commitQuarter(repo, id, String(pref.authorized_by));
    repo.db.exec("RELEASE phase7_automatic_completion");
    return result;
  } catch (e) {
    repo.db.exec("ROLLBACK TO phase7_automatic_completion");
    repo.db.exec("RELEASE phase7_automatic_completion");
    return { completed: false, blocked: (e as Error).message };
  }
}

function mechanicalFields(sheet: ReturnType<typeof sheetFor> | undefined) {
  return Object.fromEntries(
    Object.entries(sheet ?? {}).filter(([k]) =>
      /^(?:attr-|res-|cond-|willpower$)/.test(k),
    ),
  );
}
export function quarterForPrincipal(
  repo: SqliteCampaignRepository,
  id: string,
  principal: CharacterPrincipal | null,
) {
  const q = quarterView(repo, id);
  if (!q || tableGM(repo, id, principal).isTableGM) return q;
  const hidden = new Set(
    requests(repo, id)
      .filter((r) => r.gmOnly)
      .map((r) => r.id),
  );
  return {
    ...q,
    blockers: q.blockers.map((b) =>
      hidden.has(b.key)
        ? {
            ...b,
            description: "A private Table GM campsite procedure is pending.",
          }
        : b,
    ),
    last: q.last
      ? {
          ...q.last,
          packet: {
            ...q.last.packet,
            rolls: q.last.packet.rolls
              .filter(
                (r: { procedure: string }) =>
                  !["camp-mishap", "camp-target"].includes(r.procedure),
              )
              .map((r: any) =>
                r.procedure === "forage-mishap" && r.raw?.total === 1 && r.final
                  ? {
                      ...r,
                      final: {
                        ...r.final,
                        summary:
                          "One unit of vegetables was found under the recorded mishap; no Food resource die was increased.",
                      },
                    }
                  : r,
              ),
            effects: q.last.packet.effects.filter(
              (e: { kind: string }) => e.kind !== "poisonous-vegetables",
            ),
            injuries: q.last.packet.injuries.filter((r: { id: string }) =>
              mayReadCharacter(principal, id, r.id),
            ),
          },
        }
      : null,
  };
}

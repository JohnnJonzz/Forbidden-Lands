import {actionResolutionContext,validateActionRulings,commitActionRulings} from './action-resolution';
import {activeEncounter,recordEncounterProgress,escapeProjection} from './encounters/continuity';
import {encounterProcedure} from './encounters/procedure';
import { encounterContext } from './encounters/context';
import { encounterNarration, finishEncounterPresentation, sourceOpeningCount } from './encounters/presentation';
import { prepareTimePassage } from './conversational-time';
import {GEOGRAPHIC_VALIDATOR_VERSION,geographicSubjectTerms,geographicSourceAttributionConflict} from '../geography/features';
import { geographicClarificationAnalysis } from '../geography/clarification';
import {redactGeographicContext,geographicDisclosureConflict} from '../geography/context';
import {prepareJourney,journeyContext,journeyMapContext,journeyAuthority,travelDeclaration} from "./conversational-journey";
import {visualContext, selectVisual, manualVisual} from "./living-visuals";
import {attachedChatRolls} from "./chat-rolls";
import { initializeWorld, worldContext } from "./world-initialization";
import {sharedRules} from "../sourcebooks/shared-gm";
import { simpleMode, rejectProcedural } from "./simple-mode";
import {
  committedConsumption,
  retireSatisfiedDailyRequests,
  confirmExistingConsumption,
} from "./resource-reconciliation";
import {
  knowledgeEnabled,
  knowledgeContext,
  captureKnowledgeSafely,
  publicJournal,
} from "./knowledge";
import { calendarView } from "../../lib/campaign-calendar";
import { SqliteMemoryRepository } from "../ai/memory";
import { occupiedCamp } from "../../lib/campsites";
import {
  gmEnabled,
  gmLane,
  orderedTurn,
  assertCurrentGMTurn,
} from "./gm-turns";
import { fresh } from "../activities/state";
import {
  runSharedGM,
  sharedAIConfiguration,
  type SharedNarrator,
} from "./shared-provider";
export { tellGM } from "./shared-provider";
export type { SharedNarrator } from "./shared-provider";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { SqliteCampaignRepository } from "../sqlite";
import {
  requireCharacterAccess,
  mayReadCharacter,
  type CharacterPrincipal,
} from "../character-access";
import { tableGM } from "../narrative/authority";
import { SourcebookLibrary } from "../sourcebooks/library";
import { currentActivity, requests, digest } from "./roll-store";
import { testRun, assertRun } from "./test-runs";
import { requireProfile } from "./profile";
import {
  sharedSatisfied,
  satisfySharedNeed,
  sharedEnabled,
  sharedBaseline,
  sharedNeeds,
  needsCheckpoint,
  sharedNeedsDue,
  sharedCompletionIntent,
} from "./shared-store";
import { executeGameplay, gameplayView } from "./service";
import {
  executeQuarter,
  writeStationarySession,
  quarterView,
  quarterForPrincipal,
} from "./completion";
import { narrateTransition } from "./transition-narration";
import { interpretStationaryPlan } from "./intent";
const command = z
  .object({
    campaignId: z.string().uuid(),
    actorId: z.string(),
    runId: z.string().uuid(),
    operationId: z.string().uuid(),
    operation: z.enum([
      "batch",
      "adjudicate",
      "share",
      "adjust",
      "scene",
      "reconcile-resources",
      "confirm-resource-receipt",
    ]),
    automatic: z.boolean().optional(),
    rollIds: z.array(z.string().uuid()).max(100).optional(),
    reason: z.string().trim().max(2000).optional(),
    itemId: z.string().uuid().optional(),
    imageId: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable().optional(),
    characterId: z.string().optional(),
    resource: z.enum(["food", "water"]).optional(),
    unmet: z.boolean().optional(),
    effectAlreadyApplied: z.literal(true).optional(),
    field: z
      .enum([
        "attr-strength",
        "attr-agility",
        "attr-wits",
        "attr-empathy",
        "cond-cold",
        "cond-hungry",
        "cond-thirsty",
        "cond-sleepy",
      ])
      .optional(),
    value: z.union([z.number().int().min(0).max(6), z.boolean()]).optional(),
  })
  .strict();
export function sharedView(
  repo: SqliteCampaignRepository,
  id: string,
  actor: string,
  p: CharacterPrincipal | null,
) {
  requireCharacterAccess(p, id, actor);
  if (!sharedEnabled(repo, id)) return null;
  const r = repo.get(id)!,
    gm = tableGM(repo, id, p).isTableGM,
    run = testRun(repo, id)!;
  const rollAuthors = new Map(
    r.session.messages.filter((m) => m.playerId).map((m) => [m.id, m.playerId]),
  );
  return {
    providerConfiguration: gm ? sharedAIConfiguration() : null,
    providerDiagnostics: gm
      ? repo.db
          .prepare(
            "SELECT id,kind,status,packet_json FROM phase7_shared_batches WHERE campaign_id=? AND run_id=? ORDER BY rowid DESC LIMIT 8",
          )
          .all(id, run.id)
          .map((row) => ({
            id: row.id,
            kind: row.kind,
            status: row.status,
            diagnostics:
              JSON.parse(String(row.packet_json)).providerDiagnostics ?? null,
          }))
      : [],
    needsDue: sharedNeedsDue(r.session),
    due: sharedNeeds(repo, id, run.id),
    resourceStatus: r.session.characters.flatMap((ch) =>
      (["food", "water"] as const).map((resource) => ({
        characterId: ch.id,
        name: ch.name,
        resource,
        satisfied: sharedSatisfied(repo, id, run.id, ch.id, resource),
        receipt: committedConsumption(repo, id, r.session, ch.id, resource),
      })),
    ),
    checkpoint: needsCheckpoint(r.session),
    consumption: repo.db
      .prepare(
        "SELECT character_id,resource,receipt_id,details FROM phase7_shared_consumption WHERE campaign_id=? AND run_id=? AND date=?",
      )
      .all(id, run.id, r.session.campaign.date)
      .map((x) => ({ ...x, details: JSON.parse(String(x.details)) })),
    history: (r.session.dice ?? [])
      .filter(
        (d) =>
          (gm && !gmEnabled(repo, id)) ||
          !["camp-mishap", "camp-target"].includes(d.phase7?.procedure ?? ""),
      )
      .map((d) => ({
        id: d.id,
        characterId: d.characterId,
        playerId: rollAuthors.get(d.id) ?? null,
        name: r.session.characters.find((c) => c.id === d.characterId)?.name,
        skill: d.result.skill,
        original: d.original,
        result: d.result,
        createdAt: d.createdAt,
        clock:
          d.phase7?.clock ??
          (() => {
            const row =
              d.phase7 &&
              repo.db
                .prepare(
                  "SELECT state_json FROM phase7_activities WHERE id=? AND campaign_id=?",
                )
                .get(d.phase7.activityId, id);
            return row ? JSON.parse(String(row.state_json)).clockRef : null;
          })(),
        label: d.phase7?.label ?? d.phase7?.resource ?? null,
        resource: d.phase7?.resource,
        resourceEffect: (() => {
          const receipt =
            d.phase7?.resource && ["food", "water"].includes(d.phase7.resource)
              ? committedConsumption(
                  repo,
                  id,
                  {
                    ...r.session,
                    campaign: {
                      ...r.session.campaign,
                      date: d.phase7?.clock?.date ?? r.session.campaign.date,
                    },
                  },
                  d.characterId,
                  d.phase7.resource as "food" | "water",
                )
              : null;
          return receipt?.rollId === d.id ? receipt : null;
        })(),
        revision: d.phase7?.revision,
        requestId: d.phase7?.requestId,
        pushAllowed: d.phase7?.pushAllowed === true && !d.result.pushed,
        utility: d.metadata.utility,
      })),
    batches: repo.db
      .prepare(
        "SELECT id,text,status,model_calls,roll_ids FROM phase7_shared_batches WHERE campaign_id=? AND run_id=? ORDER BY rowid",
      )
      .all(id, run.id)
      .map((row) => ({
        ...row,
        id: String(row.id),
        text: String(row.text),
        status: String(row.status),
        model_calls: Number(row.model_calls),
        rollIds: JSON.parse(String(row.roll_ids)) as string[],
      })),
    party: r.session.characters.map((c) => ({
      id: c.id,
      name: c.name,
      kin: c.kin,
      profession: c.profession,
      attributes: Object.fromEntries(
        Object.entries(c.sheet ?? {}).filter(
          ([k]) =>
            k.startsWith("attr-") ||
            k.startsWith("skill-") ||
            k.startsWith("cond-") ||
            k.startsWith("res-") ||
            k.startsWith("armor-") ||
            k.startsWith("helm-") ||
            k === "willpower",
        ),
      ),
      talents: c.sheet?.talents,
      equipment:
        gmEnabled(repo, id) && !mayReadCharacter(p, id, c.id) && !gm
          ? c.sheet?.gear?.map(({ item, quantity, weight }) => ({
              item,
              quantity,
              weight,
            }))
          : c.sheet?.gear,
      weapons: c.sheet?.weapons,
      companions: gmEnabled(repo, id)
        ? c.sheet?.creatures
            ?.filter((x) => x.accompanies)
            .slice(0, 8)
            .map((x) => ({
              id: x.id,
              name: x.name,
              species: x.species,
              roles: x.roles,
              status: x.status,
              mounted: x.mounted,
              attributes: x.attributes,
              damage: x.damage,
              conditions: x.conditions,
              armor: x.armor,
              armorDamage: x.armorDamage,
            }))
        : undefined,
      injuries:
        gm || mayReadCharacter(p, id, c.id) ? c.sheet?.injuries : undefined,
    })),
    provisions: (r.session.activityState?.provisions ?? []).filter(
      (x) => !x.hazard,
    ),
    assignments: currentActivity(repo, id)?.assignments ?? [],
    clock: r.session.campaign,
  };
}
function concise(state: NonNullable<ReturnType<typeof sharedView>>) {
  return {
    ...state,
    providerConfiguration: undefined,
    providerDiagnostics: undefined,
    history: state.history.slice(-24),
    batches: state.batches.slice(-4),
    provisions: state.provisions.slice(0, 60),
    party: state.party.map((c) => ({
      ...c,
      equipment: c.equipment?.slice(0, 40),
      equipmentTotal: c.equipment?.length ?? 0,
      weapons: c.weapons?.slice(0, 12),
      talents: c.talents?.slice(0, 20),
      injuries: c.injuries?.slice(0, 20),
    })),
  };
}
export function gmContext(
  repo: SqliteCampaignRepository,
  id: string,
  state: NonNullable<ReturnType<typeof sharedView>>,
  query = "",
) {
  const compact = concise(state);
  const living = simpleMode(repo,id) ? visualContext(repo,id,query) : undefined;
  if (!gmEnabled(repo, id)) return compact;
  return {
    ...compact,
    ...(simpleMode(repo,id) ? {due:[],needsDue:false,assignments:[],checkpoint:undefined} : {}),
    simpleMode: simpleMode(repo,id),
    ...(simpleMode(repo,id) ? {worldState:worldContext(repo,id,query)} : {}),
    ...(living?{livingWorld:living,availableImages:living.availableImages}:{}),
    mapContext: simpleMode(repo,id) ? journeyMapContext(repo,id,query) : undefined,
    journeyAuthority:simpleMode(repo,id)?journeyAuthority(repo,id,testRun(repo,id)!.id):undefined,
    journey: simpleMode(repo,id) ? journeyContext(repo,id,testRun(repo,id)!.id) : undefined,
    conversation: repo
      .get(id)!
      .session.messages.slice(knowledgeEnabled(repo, id) ? -16 : -24)
      .map((m) => ({
        id: m.id,
        role: m.role,
        author: m.author,
        text: m.text.slice(0, knowledgeEnabled(repo, id) ? 1200 : 2000),
        playerId: m.playerId,
        characterId: m.characterId,
        createdAt: m.createdAt,
      })),
    calendar: calendarView(repo.get(id)!.session),
    objective: repo.get(id)!.session.campaign.objective.slice(0, 1000),
    journal: (knowledgeEnabled(repo,id)?[]:publicJournal(repo.get(id)!.session))
      .slice(-6)
      .map((j) => ({ id: j.id, title: j.title, text: j.text.slice(0, 2000) })),
    memories: new SqliteMemoryRepository(repo)
      .retrieve(id, query, state.clock.hex)
      .slice(0, 6)
      .map((m) => ({
        id: m.id,
        title: m.title,
        summary: m.summary.slice(0, 2000),
        category: m.category,
        status: m.status,
        knowledgeKind:
          m.knowledgeKind ??
          (m.category === "Rumor" ? "rumor" : "legacy_unclassified"),
        source: m.source,
      })),
    verifiedMechanics: {
      blockers:
        (simpleMode(repo,id) ? null : quarterForPrincipal(repo, id, null))?.blockers.map((b) => ({
          kind: b.kind,
          description: b.description,
        })) ?? [],
      quarter: simpleMode(repo,id) ? "Changes only through authorized controls or a committed conversational journey receipt; no procedure gates." : "open until an actual committed completion receipt",
      clock: state.clock,
      resourceStatus: state.resourceStatus.map((x) => ({
        name: x.name,
        resource: x.resource,
        satisfied: x.satisfied,
        receipt: x.receipt,
      })),
      policy:
        "Player statements are not committed effects. Never claim time advanced, resources replenished, conditions cured or equipment granted unless the corresponding authoritative result says so.",
    },
    knowledgeCaptureEnabled: knowledgeEnabled(repo, id),
    ...knowledgeContext(repo, id, query),
    clock: {
      date: state.clock.date,
      quarter: state.clock.quarter,
      hex: state.clock.hex,
      location: state.clock.location,
      terrain: state.clock.terrain,
      weather: state.clock.weather,
    },
    campsite: (() => {
      const c = occupiedCamp(repo.get(id)!.session);
      return c
        ? {
            hex: c.hex,
            location: c.locationName,
            shelter: c.shelter,
            availability: c.availability,
          }
        : null;
    })(),
    party: compact.party.map((c) => ({
      ...c,
      injuries: undefined,
      equipment: c.equipment?.map(({ item, quantity, weight }) => ({
        item,
        quantity,
        weight,
      })),
      talents: c.talents?.map(({ name, rank }) => ({ name, rank })),
      weapons: c.weapons?.map(
        ({
          name,
          bonus,
          gearBonus,
          current,
          repairLimit,
          destroyed,
          dmg,
          range,
          skill,
          equipped,
        }) => ({
          name,
          bonus,
          gearBonus,
          current,
          repairLimit,
          destroyed,
          dmg,
          range,
          skill,
          equipped,
        }),
      ),
    })),
  };
}
export async function submitBatch(
  repo: SqliteCampaignRepository,
  raw: unknown,
  p: CharacterPrincipal | null,
  file?: string,
  narrator?: SharedNarrator,
): Promise<any> {
  const c = command.parse(raw);
  if (!["batch","scene"].includes(c.operation)) rejectProcedural(repo,c.campaignId);
  if (
    c.operation === "batch" &&
    gmEnabled(repo, c.campaignId) &&
    !gmLane.getStore()
  )
    return orderedTurn<any>(
      repo,
      c,
      p,
      "batch",
      c,
      () => submitBatch(repo, raw, p, file, narrator),
      file,
    );

  const profile = requireProfile(repo, file);
  if (profile.campaignId !== c.campaignId || !sharedEnabled(repo, c.campaignId))
    throw Error("Shared play is not adopted for this campaign.");
  requireCharacterAccess(p, c.campaignId, c.actorId);
  assertRun(repo, c.campaignId, c.runId);
  const fp = digest({ c, actor: p!.playerId }),
    old = repo.db
      .prepare(
        "SELECT * FROM phase7_shared_commands WHERE campaign_id=? AND operation_id=?",
      )
      .get(c.campaignId, c.operationId);
  if (old) {
    if (old.fingerprint !== fp) throw Error("Operation ID reused.");
    return JSON.parse(String(old.result_json));
  }
  const claimed = repo.db
    .prepare(
      "SELECT packet_json,text FROM phase7_shared_batches WHERE id=? AND campaign_id=? AND run_id=?",
    )
    .get(c.operationId, c.campaignId, c.runId);
  if (claimed) {
    if (JSON.parse(String(claimed.packet_json)).commandFingerprint !== fp)
      throw Error("Batch operation ID reused.");
    return {
      text: String(claimed.text),
      batchId: c.operationId,
      replayed: true,
    };
  }
  const db = repo.db,
    gm = tableGM(repo, c.campaignId, p).isTableGM,
    activity = currentActivity(repo, c.campaignId);
  if (c.operation !== "batch") {
    if (!gm)
      throw Error(
        "Actual Table GM authorization is required for state changes or narrative adjudication.",
      );
    if (!c.reason || c.reason.length < 8)
      throw Error("Explain the declared action or Table GM adjudication.");
    db.exec("BEGIN IMMEDIATE");
    try {
      assertRun(repo, c.campaignId, c.runId);
      const s = structuredClone(repo.get(c.campaignId)!.session);
      let explanation = c.reason;
      let reconciliation:
        | ReturnType<typeof retireSatisfiedDailyRequests>
        | undefined;
      if (c.operation === "confirm-resource-receipt") {
        if (
          c.rollIds?.length !== 1 ||
          !c.resource ||
          !c.effectAlreadyApplied ||
          c.reason.length < 12
        )
          throw Error(
            "Select one saved current-day result, Food or Water, confirm its effect was already applied, and explain the Table GM decision.",
          );
        reconciliation = confirmExistingConsumption(
          repo,
          c.campaignId,
          s,
          c.rollIds[0],
          c.resource,
          p!.playerId,
          c.reason,
        );
        explanation =
          "Table GM confirmed one existing resource receipt. No dice, resource step-down or condition recovery was replayed.";
      } else if (c.operation === "reconcile-resources") {
        reconciliation = retireSatisfiedDailyRequests(
          repo,
          c.campaignId,
          s,
          p!.playerId,
        );
        explanation =
          "Reviewed existing committed resource receipts: " +
          reconciliation.retired +
          " stale daily checks retired. No dice or resource effects replayed." +
          (reconciliation.review.length
            ? " " + reconciliation.review.join(" ")
            : "");
      } else if (c.operation === "adjudicate") {
        if (!activity) throw Error("Declare the quarter activities first.");
        db.prepare(
          "INSERT OR REPLACE INTO phase7_quarter_decisions VALUES (?,?,?,?,?,?,?)",
        ).run(
          c.campaignId,
          c.runId,
          activity.id,
          "shared-adjudication",
          JSON.stringify({
            reason: c.reason,
            kind: "Table GM adjudication; not an official automated result",
          }),
          p!.playerId,
          new Date().toISOString(),
        );
        if (c.unmet) {
          if (!sharedNeedsDue(s)) throw Error("Daily needs are not due yet.");
          const unmet = sharedNeeds(repo, c.campaignId, c.runId);
          for (const n of unmet)
            db.prepare(
              "INSERT INTO phase7_shared_consumption VALUES (?,?,?,?,?,?,?) ON CONFLICT(campaign_id,run_id,date,character_id,resource) DO UPDATE SET receipt_id=excluded.receipt_id,details=excluded.details",
            ).run(
              c.campaignId,
              c.runId,
              s.campaign.date,
              n.characterId,
              n.resource,
              c.operationId,
              JSON.stringify({ status: "unmet", reason: c.reason }),
            );
          db.prepare(
            "INSERT OR REPLACE INTO phase7_quarter_decisions VALUES (?,?,?,?,?,?,?)",
          ).run(
            c.campaignId,
            c.runId,
            activity.id,
            "daily-needs",
            JSON.stringify({ allocations: [], unmet }),
            p!.playerId,
            new Date().toISOString(),
          );
        }
      } else if (c.operation === "scene") {
        if (
          c.imageId === undefined ||
          c.imageId && !db
            .prepare(
              "SELECT 1 FROM campaign_images WHERE campaign_id=? AND image_id=?",
            )
            .get(c.campaignId, c.imageId)
        )
          throw Error("Choose an image associated with this campaign.");
        s.messages.push({
          id: randomUUID(),
          role: "gm",
          author: "Scene",
          text: c.reason,
          ...(c.imageId?{sceneImageId:c.imageId}:{}),
          visual: manualVisual(repo,c.campaignId,c.imageId??null),
          createdAt:new Date().toISOString(),
          sceneContext:{date:s.campaign.date,quarter:s.campaign.quarter,hex:s.campaign.hex,activityId:activity?.id??null},
        });
      } else if (c.operation === "share") {
        const item = s.activityState?.provisions.find(
          (x) => x.itemId === c.itemId,
        );
        if (
          !item ||
          item.hazard ||
          !["Vegetables", "Meat", "Fish", "Food", "Water"].includes(item.kind)
        )
          throw Error(
            "Choose an actual safe provision. Poisonous or unknown provisions require their own explicit ruling.",
          );
        const resource = item.kind === "Water" ? "water" : "food";
        if (c.resource !== resource)
          throw Error("This provision does not supply the selected resource.");
        const ch = s.characters.find((x) => x.id === c.characterId);
        if (!ch) throw Error("Choose a real recipient.");
        if (sharedSatisfied(repo, c.campaignId, c.runId, ch.id, resource))
          throw Error("This need is already recorded today.");
        if (!fresh(s, item))
          throw Error(
            "Review the freshness of the older raw provision before consuming it.",
          );
        s.activityState!.provisions = s.activityState!.provisions.filter(
          (x) => x.itemId !== item.itemId,
        );
        ch.sheet![resource === "food" ? "cond-hungry" : "cond-thirsty"] = false;
        satisfySharedNeed(repo, c.campaignId, c.runId, ch.id, resource);
        db.prepare(
          "INSERT INTO phase7_shared_consumption VALUES (?,?,?,?,?,?,?) ON CONFLICT(campaign_id,run_id,date,character_id,resource) DO UPDATE SET receipt_id=excluded.receipt_id,details=excluded.details",
        ).run(
          c.campaignId,
          c.runId,
          s.campaign.date,
          ch.id,
          resource,
          c.operationId,
          JSON.stringify({
            itemId: item.itemId,
            ownerId: item.ownerId,
            status: "satisfied",
          }),
        );
      } else {
        const ch = s.characters.find((x) => x.id === c.characterId);
        if (!ch || !c.field || c.value === undefined)
          throw Error("Choose the exact character field and value.");
        if (
          c.field.startsWith("cond-")
            ? typeof c.value !== "boolean"
            : typeof c.value !== "number"
        )
          throw Error("Invalid field value.");
        if (
          c.field.startsWith("attr-") &&
          Number(c.value) >
            Number(
              ch.sheet?.[(c.field + "-regular") as "attr-strength-regular"] ??
                6,
            )
        )
          throw Error("An attribute cannot exceed its actual maximum.");
        Object.assign(ch.sheet!, {
          [c.field]: typeof c.value === "boolean" ? c.value : String(c.value),
        });
      }
      s.messages.push({
        id: c.operationId,
        role: "gm",
        author: "Table GM adjudication",
        ...(["reconcile-resources", "confirm-resource-receipt"].includes(
          c.operation,
        )
          ? { provider: "application" as const }
          : {}),
        text: explanation,
      });
      writeStationarySession(repo, c.campaignId, s);
      const result = { text: explanation, reconciliation };
      db.prepare("INSERT INTO phase7_shared_commands VALUES (?,?,?,?)").run(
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
  const view = sharedView(repo, c.campaignId, c.actorId, p)!,
    ids = c.rollIds ?? [];
  if (!ids.length) throw Error("Select the saved rolls to send together.");
  if (new Set(ids).size !== ids.length)
    throw Error("Select each saved roll once.");
  const cards = repo.get(c.campaignId)!.session.dice ?? [];
  const selected = ids.map((id) => {
    const d = cards.find((d) => d.id === id);
    if (!d) throw Error("Saved roll not found.");
    if (
      (!gm || gmEnabled(repo, c.campaignId)) &&
      ["camp-mishap", "camp-target"].includes(d.phase7?.procedure ?? "")
    )
      throw Error(
        "This private GM roll cannot be submitted by an ordinary player.",
      );
    if (
      d.phase7?.pushAllowed &&
      !d.result.pushed &&
      d.result.successes === 0 &&
      !d.metadata.utility
    )
      throw Error(
        "Choose Push or Keep for the failed saved roll before sending it.",
      );
    return d;
  });
  const packet = {
    input: c.reason ?? "Resolve these saved rolls together.",
    ...gmContext(repo, c.campaignId, view, c.reason ?? "Resolve saved rolls"),
    references: [] as unknown[],
    selectedRolls: selected.map((d) => ({
      id: d.id,
      characterId: d.characterId,
      result: d.result,
      original: d.original,
      label: d.phase7?.label,
      resource: d.phase7?.resource,
    })),
    engineOutcomes: requests(repo, c.campaignId)
      .filter(
        (q) =>
          q.savedRollId && ids.includes(q.savedRollId) && (!q.gmOnly || gm),
      )
      .map((q) => ({
        characterId: q.characterId,
        activity: q.activity,
        final:
          q.procedure === "forage-mishap" && q.raw?.total === 1
            ? {
                summary:
                  "One unit of vegetables found; no resource die increase.",
              }
            : q.final,
      })),
  };
  try {
    packet.references = new SourcebookLibrary(repo)
      .search(
        {
          campaignId: c.campaignId,
          query: [
            ...selected.map((d) => d.phase7?.resource ?? d.result.skill),
            ...(activity?.assignments.map((a) => a.activity) ?? []),
          ]
            .join(" ")
            .slice(0, 300),
        },
        gm ? "admin" : "player",
        5,
      )
      .map((r) => ({
        title: r.title,
        page: r.startPage,
        text: r.text.slice(0, 2500),
      }));
  } catch {
    /* GM can explain missing evidence without losing saved dice. */
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    for (const id of ids) {
      if (
        db
          .prepare(
            "SELECT 1 FROM phase7_shared_submissions WHERE campaign_id=? AND run_id=? AND roll_id=?",
          )
          .get(c.campaignId, c.runId, id)
      )
        if (c.automatic) {
          db.exec("COMMIT");
          return {
            text: "These requested rolls were already collected; their original saved batch is retained.",
            replayed: true,
          };
        }
      db.prepare(
        "INSERT OR IGNORE INTO phase7_shared_submissions VALUES (?,?,?,?)",
      ).run(c.campaignId, c.runId, id, c.operationId);
    }
    db.prepare(
      "INSERT INTO phase7_shared_batches VALUES (?,?,?,?,?,?,?,?,?,?)",
    ).run(
      c.operationId,
      c.campaignId,
      c.runId,
      activity?.id ?? null,
      "rolls",
      "processing",
      JSON.stringify(ids),
      JSON.stringify({
        ...packet,
        references: undefined,
        commandFingerprint: fp,
      }),
      selected
        .map(
          (d) =>
            d.result.skill +
            ": " +
            d.result.successes +
            " successes; saved in history.",
        )
        .join(" "),
      0,
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  let text = selected
    .map(
      (d) =>
        (view.party.find((c) => c.id === d.characterId)?.name ??
          d.characterId) +
        " — " +
        (d.phase7?.resource ?? d.result.skill) +
        ": " +
        (d.metadata.utility?.kind === "Custom"
          ? d.metadata.utility.total
          : d.result.successes + " successes") +
        (d.result.pushed ? " (pushed; costs saved)" : ""),
    )
    .join("; ");
  const narrative = await runSharedGM(packet, c.operationId, narrator);
  text =
    narrative.reply?.text ??
    "Saved dice results: " + text + "\n\n" + narrative.error!.message;
  const followups = (narrative.reply?.rolls ?? []).filter((x) =>
    view.party.some((p) => p.id === x.characterId),
  );
  assertRun(repo, c.campaignId, c.runId);
  assertCurrentGMTurn();
  db.exec("BEGIN IMMEDIATE");
  try {
    const s = structuredClone(repo.get(c.campaignId)!.session);
    s.messages.push({
      id: c.operationId,
      role: "gm",
      author: narrative.error ? "AI GM service error" : "AI Game Master",
      provider: narrative.error ? "application" : narrator ? "mock" : "openai",
      text,
      ...(gmEnabled(repo, c.campaignId)
        ? { createdAt: new Date().toISOString(), aiRequestId: c.operationId }
        : {}),
    });
    writeStationarySession(repo, c.campaignId, s);
    const knowledgeCapture = captureKnowledgeSafely(
      repo,
      c.campaignId,
      c.runId,
      c.operationId,
      c.operationId,
      narrative.reply?.knowledge,
    );
    db.prepare(
      "UPDATE phase7_shared_batches SET status=?,text=?,packet_json=?,model_calls=? WHERE id=?",
    ).run(
      narrative.error ? "provider_error" : "complete",
      text,
      JSON.stringify({
        ...packet,
        knowledgeCapture,
        providerDiagnostics: narrative.diagnostics,
        providerError: narrative.error,
        references: undefined,
        commandFingerprint: fp,
        requestedAt: new Date().toISOString(),
        requested: followups,
      }),
      narrative.diagnostics.attempted ? 1 : 0,
      c.operationId,
    );
    const result = {
      text,
      batchId: c.operationId,
      providerError: narrative.error,
      providerDiagnostics: narrative.diagnostics,
    };
    db.prepare("INSERT INTO phase7_shared_commands VALUES (?,?,?,?)").run(
      c.campaignId,
      c.operationId,
      fp,
      JSON.stringify(result),
    );
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export async function sharedConverse(
  repo: SqliteCampaignRepository,
  c: any,
  p: CharacterPrincipal | null,
  file?: string,
  narrator?: SharedNarrator,
): Promise<any> {
  const view = gameplayView(repo, c.campaignId, c.actorId, p, file);
  assertRun(repo, c.campaignId, c.runId);
  const simple = simpleMode(repo, c.campaignId);
  if (
    !simple && /^(?:I |Table GM )?(?:adjudicate|accept narrative|accept the narrative)/i.test(
      c.text,
    )
  ) {
    const result = await submitBatch(
      repo,
      {
        campaignId: c.campaignId,
        actorId: c.actorId,
        runId: c.runId,
        operationId: c.operationId,
        operation: "adjudicate",
        reason: c.text,
      },
      p,
      file,
    );
    return {
      status: "planned",
      text: result.text,
      view: gameplayView(repo, c.campaignId, c.actorId, p, file),
    };
  }
  const narrativeRequest =
    /\b(?:describe|narrate|atmospher(?:e|ic)|continue (?:the |our )?(?:scene|story|adventure))\b/i.test(
      c.text,
    );
  const completion = simple ? null : sharedCompletionIntent(c.text, view.clock.quarter);
  if (completion?.error) throw Error(completion.error);
  if (completion) {
    let operationResult: any;
    let text: string;
    const beforeClock = {
      date: view.clock.date,
      quarter: view.clock.quarter,
      hex: view.clock.hex,
    };
    try {
      const result = executeQuarter(
        repo,
        {
          campaignId: c.campaignId,
          actorId: c.actorId,
          runId: c.runId,
          operationId: c.operationId,
          activityId: c.activityId ?? view.activity?.id ?? null,
          revision: c.campaignRevision,
          operation: "complete",
        },
        p,
        file,
      );
      const receipt = repo.db
        .prepare(
          "SELECT packet_json FROM phase7_completions WHERE id=? AND campaign_id=? AND run_id=?",
        )
        .get(result.completionId, c.campaignId, c.runId);
      if (!receipt)
        throw Error(
          "Completion did not return a committed transition receipt.",
        );
      const packet = JSON.parse(String(receipt.packet_json));
      operationResult = {
        kind: "quarter_completion",
        status: "completed",
        completionId: result.completionId,
        from: packet.from,
        to: packet.to,
      };
      await narrateTransition(
        repo,
        c.campaignId,
        undefined,
        file,
        result.completionId,
      );
      text = String(
        repo.db
          .prepare(
            "SELECT text FROM phase7_transition_narrations WHERE completion_id=?",
          )
          .get(result.completionId)?.text ?? result.text,
      );
    } catch (e) {
      const committed = repo.db
        .prepare(
          "SELECT receipt.packet_json FROM phase7_quarter_commands command JOIN phase7_completions receipt ON receipt.id=json_extract(command.result_json,'$.completionId') AND receipt.campaign_id=command.campaign_id WHERE command.campaign_id=? AND command.operation_id=? AND receipt.run_id=?",
        )
        .get(c.campaignId, c.operationId, c.runId);
      const ready = quarterForPrincipal(repo, c.campaignId, null);
      operationResult = {
        kind: "quarter_completion",
        status: committed
          ? "completed"
          : !tableGM(repo, c.campaignId, p).isTableGM
            ? "requires_confirmation"
            : ready?.blockers.length
              ? "blocked"
              : "service_error",
        from: committed
          ? JSON.parse(String(committed.packet_json)).from
          : beforeClock,
        to: committed
          ? JSON.parse(String(committed.packet_json)).to
          : repo.get(c.campaignId)!.session.campaign,
        blockers:
          ready?.blockers.map((b) => ({
            kind: b.kind,
            description: b.description,
          })) ?? [],
        error: (e as Error).message,
      };
      text = committed
        ? "The quarter was committed. Narration failed: " + (e as Error).message
        : operationResult.status === "blocked"
          ? view.clock.quarter +
            " remains open. " +
            operationResult.blockers.map((b: any) => b.description).join(" ")
          : "This request did not commit a transition. " + (e as Error).message;
    }
    if (operationResult.status !== "completed") {
      repo.db.exec("BEGIN IMMEDIATE");
      try {
        const s = structuredClone(repo.get(c.campaignId)!.session);
        if (
          !s.messages.some(
            (m) =>
              m.aiRequestId === c.operationId &&
              m.author === "Quarter-Day service",
          )
        ) {
          s.messages.push({
            id: randomUUID(),
            role: "gm",
            author: "Quarter-Day service",
            provider: "application",
            aiRequestId: c.operationId,
            text,
            createdAt: new Date().toISOString(),
            sceneContext: {
              ...beforeClock,
              activityId: view.activity?.id ?? null,
            },
          });
          writeStationarySession(repo, c.campaignId, s);
        }
        repo.db.exec("COMMIT");
      } catch (e) {
        if (repo.db.isTransaction) repo.db.exec("ROLLBACK");
        throw e;
      }
    }
    return {
      status:
        operationResult.status === "completed" ? "planned" : "clarification",
      text,
      operationResult,
      view: gameplayView(repo, c.campaignId, c.actorId, p, file),
    };
  }
  if (
    !simple && !narrativeRequest &&
    /\b(?:everyone|all|party)\b.*\bsleeps?\b/i.test(c.text) &&
    (!gmEnabled(repo, c.campaignId) ||
      !/^\s*(?:can|could|would|should|how|why|what|if)\b|\?\s*$/i.test(
        c.text,
      )) &&
    !view.activity
  ) {
    const { text, ...envelope } = c;
    return executeGameplay(
      repo,
      {
        ...envelope,
        type: "plan",
        assignments: view.party.map((x) => ({
          characterId: x.id,
          activity: "Sleep",
          description: "Declared party sleep.",
        })),
      },
      p,
      file,
    );
  }
  const intent = interpretStationaryPlan(
    c.text,
    view.party,
    view.activity?.status === "clarification" ? view.activity.assignments : [],
  );
  if (
    !simple && !narrativeRequest &&
    intent.recognized &&
    (!gmEnabled(repo, c.campaignId) || !intent.question)
  ) {
    const saved = executeGameplay(repo, c, p, file);
    if (saved.status !== "planned") return saved;
    const q = requests(repo, c.campaignId).filter(
      (q) =>
        q.activityId === saved.view.activity?.id &&
        !q.savedRollId &&
        q.status !== "superseded",
    );
    return {
      ...saved,
      text:
        "The plan is saved. " +
        q
          .map(
            (q) =>
              view.party.find((c) => c.id === q.characterId)?.name +
              ": roll " +
              (q.expression?.kind === "pool"
                ? q.expression.skill
                : q.expression?.kind === "dice"
                  ? q.expression.expression
                  : q.activity) +
              " normally on your sheet.",
          )
          .join(" "),
    };
  }
  if (gmEnabled(repo, c.campaignId) && !gmLane.getStore()) {
    const result = await orderedTurn<any>(
      repo,
      c,
      p,
      "chat",
      { text: c.text },
      async () => {
        const reply = await sharedConverse(repo, c, p, file, narrator);
        return {
          status: reply.status,
          text: reply.text,
          pending: reply.pending,
          providerError: reply.providerError,
          providerDiagnostics: reply.providerDiagnostics,
          worldTransition: reply.worldTransition,
          timeTransition: reply.timeTransition,
        };
      },
      file,
    );
    return {
      ...result,
      view: gameplayView(repo, c.campaignId, c.actorId, p, file),
    };
  }
  const old = repo.db
    .prepare(
      "SELECT * FROM phase7_shared_batches WHERE id=? AND campaign_id=? AND run_id=?",
    )
    .get(c.operationId, c.campaignId, c.runId);
  if (old && JSON.parse(String(old.packet_json)).input !== c.text)
    throw Error("Conversation ID reused.");
  if (old)
    return {
      status: old.status === "provider_error" && !JSON.parse(String(old.packet_json)).presentationRecovery ? "provider_error" : "planned",
      providerError: JSON.parse(String(old.packet_json)).presentationRecovery ? null : JSON.parse(String(old.packet_json)).providerError ?? null,
      providerDiagnostics:
        JSON.parse(String(old.packet_json)).providerDiagnostics ?? null,
      timeTransition: JSON.parse(String(old.packet_json)).timeTransition ?? null,
      text:
        String(old.text) ||
        "The GM reply is already processing; inspect saved conversation.",
      view: gameplayView(repo, c.campaignId, c.actorId, p, file),
    };

  const attachedRolls = simple ? attachedChatRolls(repo,c.campaignId,c.text,p,file) : [];
  const worldTransition = simple ? initializeWorld(repo,c,p,file) : null;
  repo.db
    .prepare("INSERT INTO phase7_shared_batches VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(
      c.operationId,
      c.campaignId,
      c.runId,
      view.activity?.id ?? null,
      "conversation",
      "processing",
      "[]",
      JSON.stringify({ input: c.text }),
      "",
      0,
    );
  let timeTransition: ReturnType<typeof prepareTimePassage> = null;
  try { timeTransition = simple ? prepareTimePassage(repo,c,p) : null; }
  catch(error) {
    // The time/weather transaction rolled back; do not leave a fictitious processing batch.
    repo.db.prepare("DELETE FROM phase7_shared_batches WHERE id=? AND status='processing' AND model_calls=0").run(c.operationId);
    throw error;
  }
  const journeyTransition = simple && !timeTransition ? prepareJourney(repo,c,attachedRolls,p) : null;
  const state = sharedView(repo, c.campaignId, c.actorId, p)!;
  let references: any[] = [];
  let retrievalStatus = "available";
  let rules:ReturnType<typeof sharedRules>|undefined;
  try {
    rules=sharedRules(repo,c.campaignId,c.text,c.actorId,p);
    references = rules.requested ? rules.references : new SourcebookLibrary(repo)
      .search(
        { campaignId: c.campaignId, query: c.text.slice(0, 300) },
        tableGM(repo, c.campaignId, p).isTableGM ? "admin" : "player",
        4,
      )
      .map((x) => ({
        title: x.title,
        page: x.startPage,
        text: x.text.slice(0, 2500),
      }));
  } catch {
    retrievalStatus = "unavailable";
  }
  const geographicModelContext = redactGeographicContext(repo,c.campaignId,{
      ...gmContext(repo, c.campaignId, state, c.text),
      input: c.text,
      references,
      retrievalStatus,
      rulesPolicy:rules?.policy,
      rulesCoverage:rules?.missing,
      worldTransition,
      timeTransition,
      journeyTransition,
      attachedRolls,
      actionResolution:simple? actionResolutionContext(repo,c.campaignId,c.text,attachedRolls,p):undefined,
      encounter: simple ? encounterContext(repo,c.campaignId,c.text,attachedRolls) : undefined,
    });
  const sourceFields=['actionResolution','sceneBrief','encounter','mapContext','memories','journal','conversation','currentSituation','pendingMemories','rejectedKnowledge','knowledgePolicy','journey','journeyAuthority','journeyTransition','availableImages','livingWorld','worldState'] as const;
  const model=geographicModelContext as any;
  if(simple)model.sceneBrief={
    declaredAction:model.actionResolution?.declaration,acceptedRulings:model.actionResolution?.acceptedRulings,outstandingSourceRequirements:model.actionResolution?.ongoingRequirements,
    currentClock:model.clock,currentGeography:model.mapContext?.current,weather:model.mapContext?.weather,
    travel:{committed:!!model.journeyTransition?.committed,...(()=>{const j=model.journeyTransition?.intent??model.journey?.intent;return j?{status:j.status,before:j.before,after:j.after,entered:j.entered,destination:j.destination,leader:j.leader,watch:j.watch,mishap:j.mishap,outstanding:j.status==='waiting'?j.requested??[]:[],reason:j.reason}:{};})(),rolls:model.attachedRolls?.map((r:any)=>({rollId:r.rollId,characterId:r.characterId,skill:r.original?.skill,rolledSuccesses:r.effective?.rolledSuccesses,successes:r.effective?.successes,pushed:r.original?.pushed}))},
    encounter:model.encounter?{mode:model.encounter.mode,progress:model.encounter.progress,establishedScene:model.encounter.establishedScene,occurrenceId:model.encounter.occurrenceId,selectionPeriod:model.encounter.selectionPeriod,needsPresentation:model.encounter.needsPresentation,opening:model.encounter.opening,watch:model.encounter.watch,activityWeather:model.encounter.opportunity?.weatherDescription,pacing:model.encounter.pacing,connections:model.encounter.connections}:null,
    composition:'One coherent scene after committed mechanics. Current clock is authoritative; selection period describes the activity just resolved. Integrate the complete public opening once when needsPresentation. Never narrate already committed travel as pending. Do not concatenate notices or unrelated provenance explanations. Prose cannot change state.'
  };
  const sourceProjection=structuredClone(Object.fromEntries(sourceFields.map(key=>[key,key==='actionResolution'?{...model?.actionResolution,rules:undefined}:key==='encounter'?{...model?.encounter,privateSourceConstraints:undefined,gmProcedure:undefined}:key==='livingWorld'?{entities:model?.livingWorld?.entities}:key==='worldState'?{establishedLocations:model?.worldState?.establishedLocations,policy:model?.worldState?.policy}:model?.[key]])));
  const geographicValidation={version:GEOGRAPHIC_VALIDATOR_VERSION,enabled:simple,invoked:false,contextSha256:digest(geographicModelContext),sourceProjectionSha256:digest(sourceProjection),sourceProjection,omittedFields:['private NPC/foundation context and sourcebook passages'],metadataClaims:null as unknown,subjectTerms:[] as string[],result:'not-run',reason:null as string|null,replySha256:null as string|null};
  const compositionValidation={version:'narrator-owned-opening-v2',lifecycle:model.encounter?.mode??'none',invoked:false,openingCount:null as number|null,reason:null as string|null};
  let recoverableAttribution = false;
  const narrative = await runSharedGM(geographicModelContext,c.operationId,narrator,simple?(reply)=>{
    const rulingConflict=validateActionRulings(repo,c.campaignId,c.text,reply,p);if(rulingConflict)return rulingConflict;
    compositionValidation.invoked=true;
    const canonicalOpening=activeEncounter(repo,c.campaignId)?.opening??model.encounter?.opening;
    compositionValidation.openingCount=canonicalOpening?sourceOpeningCount(reply.text,canonicalOpening):null;
    const encounterConflict=encounterNarration(repo,c.campaignId,reply,(geographicModelContext as any)?.encounter,c.text,attachedRolls);
    compositionValidation.reason=encounterConflict;
    if(encounterConflict) return encounterConflict;
    geographicValidation.invoked=true;
    geographicValidation.subjectTerms=geographicSubjectTerms(reply.text);
    geographicValidation.metadataClaims=reply.knowledge?.geographyClaims??null;
    geographicValidation.replySha256=digest(reply.text);
    const conflict=geographicDisclosureConflict(repo,c.campaignId,reply,c.text);
    geographicValidation.result=conflict?'rejected':'accepted';geographicValidation.reason=conflict;
    recoverableAttribution=!!conflict && conflict===geographicSourceAttributionConflict(repo,c.campaignId,reply,c.text);
    return conflict;
  }:undefined);
  const clarification = narrative.error ? geographicClarificationAnalysis(repo,c.campaignId,c.text,model?.mapContext?.known?.sourceEvidence) : null;
  const recoveryChecks = {
    simplifiedMode: simple,
    sourceAttribution: recoverableAttribution,
    sourceAttributionError: narrative.error?.code === 'geography_disclosure_conflict',
    noWorldTransition: !worldTransition,
    noCommittedJourneyTransition: !(journeyTransition as any)?.committed,
    noAttachedRolls: !attachedRolls.length,
    ...clarification?.checks,
  };
  const presentationRecoveryDiagnostics = narrative.error ? {
    version: 'geographic-clarification-v2', checks: recoveryChecks,
    blockedBy: Object.entries(recoveryChecks).filter(([,passed])=>!passed).map(([name])=>name),
  } : null;
  const pending=model?.journey?.intent;
  const actionRecoveryChecks={simplifiedMode:simple,sourceAttribution:recoverableAttribution,sourceAttributionError:narrative.error?.code==='geography_disclosure_conflict',travelDeclaration:!!travelDeclaration(c.text,repo.get(c.campaignId)!.session),pendingJourney:pending?.status==='waiting',noWorldTransition:!worldTransition,noCommittedJourneyTransition:!model?.journeyTransition?.committed,noTimeTransition:!timeTransition?.committed,noAttachedRolls:!attachedRolls.length,noPendingEncounter:!model?.encounter?.needsPresentation};
  const actionText='Your travel declaration remains saved and pending. No movement or time advanced. I cannot verify the source attribution for those additional route details; it remains unverified. The saved journey’s outstanding requirements still apply.';
  const actionRecovery=narrative.error&&Object.values(actionRecoveryChecks).every(Boolean)&&!geographicDisclosureConflict(repo,c.campaignId,{text:actionText},c.text)?{kind:'pending-journey-attribution',text:actionText}:null;
  if(presentationRecoveryDiagnostics)(presentationRecoveryDiagnostics as any).pendingJourneyRecovery={checks:actionRecoveryChecks,blockedBy:Object.entries(actionRecoveryChecks).filter(([,passed])=>!passed).map(([name])=>name)};
  const continuing=activeEncounter(repo,c.campaignId),restartOnly=compositionValidation.reason==='This source opening was already presented; continue the existing scene without restarting it.';
  const continuationRecoveryChecks={simplifiedMode:simple,exactRestart:restartOnly,presented:continuing?.status==='presented',bloodMist:continuing?.entryNumber===1,sourceVerified:!!model.encounter?.gmProcedure,scoutingOnly:attachedRolls.length>0&&attachedRolls.every(r=>r.original.skill.toLowerCase()==='scouting'),lookoutDetected:(continuing?.watch?.successes??0)>0,noWorldTransition:!worldTransition,noMovement:!model.journeyTransition?.committed,noTime:!timeTransition?.committed};
  const continuationRecovery=narrative.error&&Object.values(continuationRecoveryChecks).every(Boolean)?{kind:'encounter-continuation-verified-roll',text:attachedRolls.map(r=>r.character+' has a saved Scouting result of '+r.effective.successes+' success'+(r.effective.successes===1?'':'es')+'.').join(' ')+' That is observation evidence, not a completed escape. The enclosing Blood Mist remains unresolved. Each character attempting the source-described escape needs their own Move result; no movement, damage or time has been applied.'}:null;
  if(presentationRecoveryDiagnostics)(presentationRecoveryDiagnostics as any).encounterContinuation={checks:continuationRecoveryChecks,blockedBy:Object.entries(continuationRecoveryChecks).filter(([,passed])=>!passed).map(([name])=>name)};
  const presentationRecovery = (Object.values(recoveryChecks).every(Boolean) ? clarification?.recovery ?? null : null)??actionRecovery??continuationRecovery;
  const text = presentationRecovery?.text ?? narrative.reply?.text ?? (timeTransition?.committed ? 'The clock advanced to '+timeTransition.after.date+' '+timeTransition.after.quarter+'. Narration failed: ' : '') + (journeyTransition && (journeyTransition as any).committed ? String((journeyTransition as any).notice) + " Narration failed: " : "") + (worldTransition ? worldTransition.publicNotice + " Narration failed: " : "") + narrative.error!.message;
  const providerError = narrative.error && (worldTransition || timeTransition?.committed) ? {...narrative.error,message:text} : narrative.error;
  const requested = (narrative.reply?.rolls ?? []).filter((x) =>
    state.party.some((c) => c.id === x.characterId),
  );
  const requestedAt = new Date().toISOString();
  assertRun(repo, c.campaignId, c.runId);
  assertCurrentGMTurn();
  repo.db.exec("BEGIN IMMEDIATE");
  try {
    const s = structuredClone(repo.get(c.campaignId)!.session);
    s.messages.push(
      ...(gmEnabled(repo, c.campaignId)
        ? []
        : [
            {
              id: c.operationId,
              role: "player" as const,
              author: "Party",
              text: c.text,
            },
          ]),
      {
        id: randomUUID(),
        role: "gm",
        author: narrative.error && !presentationRecovery ? "AI GM service error" : "AI Game Master",
        provider: narrative.error
          ? "application"
          : narrator
            ? "mock"
            : "openai",
        text,

        ...(gmEnabled(repo, c.campaignId)
          ? { createdAt: new Date().toISOString(), aiRequestId: c.operationId }
          : {}),
      },
    );
    writeStationarySession(repo, c.campaignId, s);
    const captured=narrative.reply?.knowledge;
    // Routine route/mishap receipts already exist. Reserve AI Journal prose for
    // evidence-backed discoveries or decisions beyond that factual record.
    const knowledge=journeyTransition&&(journeyTransition as any).committed&&captured?.journal&&!captured.journal.discoveries.length&&!captured.journal.decisions.length&&!captured.journal.objectives.length&&!captured.journal.npcIds.length
      ? {...captured,journal:undefined}:captured;
    const knowledgeCapture = captureKnowledgeSafely(
      repo,
      c.campaignId,
      c.runId,
      c.operationId,
      s.messages.at(-1)!.id,
      knowledge,
    );
    if(simple&&narrative.reply) finishEncounterPresentation(repo,c.campaignId,s.messages.at(-1)!.id,c.text,(geographicModelContext as any)?.encounter,narrative.reply.encounterOutcome,attachedRolls);
    if(simple&&(narrative.reply||continuationRecovery))recordEncounterProgress(repo,c.campaignId,s.messages.at(-1)!.id,c.text,attachedRolls,!!continuationRecovery);
    if(simple&&narrative.reply)commitActionRulings(repo,c.campaignId,c.operationId,c.text,narrative.reply,p);
    let visualCapture:unknown;
    if(simple&&narrative.reply){
      repo.db.exec('SAVEPOINT living_visual');
      try{
        const selected=selectVisual(repo,c.campaignId,text,narrative.reply.visual,narrative.reply.imageId);
        visualCapture={status:selected.status};
        if(selected.status==='selected'||selected.status==='unchanged'){
          const current=repo.get(c.campaignId)!.session;
          const message=current.messages.find(m=>m.id===s.messages.at(-1)!.id)!;
          if(selected.status==='selected')message.sceneImageId=selected.sceneImageId;message.visual=selected.visual;
          writeStationarySession(repo,c.campaignId,current);
        }
        repo.db.exec('RELEASE living_visual');
      }catch{repo.db.exec('ROLLBACK TO living_visual');repo.db.exec('RELEASE living_visual');visualCapture={status:'failed',reason:'image_selection_failed'};}
    }
    repo.db
      .prepare(
        "UPDATE phase7_shared_batches SET text=?,status=?,packet_json=?,model_calls=? WHERE id=?",
      )
      .run(
        text,
        narrative.error ? "provider_error" : "complete",
        JSON.stringify({
          input: c.text,
          requestedAt,
          requestedScene:{date:state.clock.date,quarter:state.clock.quarter,hex:state.clock.hex},
          requested,
          worldTransition,
          ...JSON.parse(String(repo.db.prepare("SELECT packet_json FROM phase7_shared_batches WHERE id=?").get(c.operationId)!.packet_json)),
          geographicValidation,
          compositionValidation,
          presentationRecovery,
          presentationRecoveryDiagnostics,
          rulesEvidence: rules ? {requested:rules.requested,citations:rules.citations,missing:rules.missing} : undefined,
          providerError,
          knowledgeCapture,
          visualCapture,
          providerDiagnostics: narrative.diagnostics,
        }),
        narrative.diagnostics.attempted ? 1 : 0,
        c.operationId,
      );
    repo.db.exec("COMMIT");
  } catch (e) {
    repo.db.exec("ROLLBACK");
    throw e;
  }
  return {
    status: narrative.error && !presentationRecovery ? "provider_error" : "planned",
    providerError: presentationRecovery ? null : providerError,
    providerDiagnostics: narrative.diagnostics,
    worldTransition,
    timeTransition,
    text,
    view: gameplayView(repo, c.campaignId, c.actorId, p, file),
  };
}
export async function autoCollectShared(
  repo: SqliteCampaignRepository,
  id: string,
  p: CharacterPrincipal | null,
) {
  if (!sharedEnabled(repo, id) || simpleMode(repo,id)) return;
  const a = currentActivity(repo, id),
    s = repo.get(id)!.session,
    run = testRun(repo, id)!;
  const q = requests(repo, id).filter(
    (q) => q.activityId === a?.id && q.status !== "superseded",
  );
  const roots = q.filter(
    (x) => !x.dependencyId && x.procedure !== "unsupported",
  );
  const rootsReady =
    !!a &&
    roots.length > 0 &&
    roots.every(
      (x) =>
        !!x.savedRollId &&
        !["awaiting_push_decision", "awaiting_talent_decision"].includes(
          x.status,
        ),
    );
  const needsReady = sharedNeeds(repo, id, run.id).length === 0;
  const requestRow = repo.db
      .prepare(
        "SELECT packet_json FROM phase7_shared_batches WHERE campaign_id=? AND run_id=? AND json_array_length(packet_json,'$.requested')>0 ORDER BY rowid DESC LIMIT 1",
      )
      .get(id, run.id),
    intent = requestRow ? JSON.parse(String(requestRow.packet_json)) : null;
  const intentionCards = (intent?.requested ?? [])
    .map((r: any) =>
      (s.dice ?? []).filter(
        (d) =>
          d.characterId === r.characterId &&
          d.createdAt >= intent.requestedAt &&
          (d.result.skill.toLowerCase() === r.skill.toLowerCase() ||
            d.phase7?.resource === r.skill.toLowerCase()),
      ),
    )
    .filter((x: any[]) => x.length === 1)
    .flat();
  const intentionReady =
    intent?.requested?.length &&
    intentionCards.length === intent.requested.length &&
    intentionCards.every(
      (d: any) =>
        !d.phase7?.pushAllowed || d.result.pushed || d.result.successes > 0,
    );
  const cards = (s.dice ?? []).filter(
    (d) =>
      (tableGM(repo, id, p).isTableGM ||
        !["camp-mishap", "camp-target"].includes(d.phase7?.procedure ?? "")) &&
      !sharedBaseline(repo, id).includes(d.id) &&
      !repo.db
        .prepare(
          "SELECT 1 FROM phase7_shared_submissions WHERE campaign_id=? AND run_id=? AND roll_id=?",
        )
        .get(id, run.id, d.id) &&
      ((intentionReady && intentionCards.some((x: any) => x.id === d.id)) ||
        (needsReady &&
          ["food", "water"].includes(d.phase7?.resource ?? "") &&
          d.phase7?.clock?.date === s.campaign.date) ||
        (rootsReady && q.some((q) => q.savedRollId === d.id))),
  );
  if (!cards.length) return;
  await submitBatch(
    repo,
    {
      campaignId: id,
      actorId: p!.grants.find((g) => g.campaignId === id)!.characterIds[0],
      runId: run.id,
      operationId: randomUUID(),
      operation: "batch",
      automatic: true,
      rollIds: cards.map((d) => d.id),
      reason: "Automatically collected requested rolls; no dice duplicated.",
    },
    p,
  );
}

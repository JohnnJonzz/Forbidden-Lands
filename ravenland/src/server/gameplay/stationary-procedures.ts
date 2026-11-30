import { randomUUID } from "node:crypto";
import type { SqliteCampaignRepository } from "../sqlite";
import type { RollRequest, DiceSpec } from "../../lib/gameplay-rolls";
import type { PendingDice } from "../../lib/dice/schema";
import type { Session } from "../../lib/types";
import { mechanicalCharacter } from "../mechanical-character";
import { requests, putRequest, currentActivity } from "./roll-store";
import { stationaryRules, campMishap, forageMishap } from "./stationary-rules";
import { isCompletionActivity } from "./completion-upgrade";
import { testRun } from "./test-runs";
import { coldEvidence } from "./cold-rules";
import { usableCamp, occupiedCamp } from "../../lib/campsites";
export function queueProcedure(
  repo: SqliteCampaignRepository,
  campaignId: string,
  activityId: string,
  characterId: string,
  procedure: RollRequest["procedure"],
  expression: DiceSpec | null,
  sources: RollRequest["sources"],
  dependencyId: string | null = null,
  gmOnly = false,
) {
  const old = requests(repo, campaignId).find(
    (q) =>
      q.activityId === activityId &&
      q.characterId === characterId &&
      q.procedure === procedure &&
      q.dependencyId === dependencyId &&
      q.status !== "superseded",
  );
  if (old) return old;
  const now = new Date().toISOString(),
    r: RollRequest = {
      id: randomUUID(),
      campaignId,
      activityId,
      characterId,
      activity: procedure === "cold" ? "Cold Exposure" : procedure,
      procedure,
      expression,
      sources,
      dependencyId,
      gmOnly,
      modifiers: [],
      scopedModifiers: [],
      pushEligible: expression?.kind === "pool",
      artifactAllowed: false,
      talents: [],
      forageTarget: null,
      interventions: [],
      status: expression ? "awaiting_roll" : "awaiting_mechanical_review",
      savedRollId: null,
      savedRollRevision: null,
      raw: null,
      final: null,
      review: null,
      revision: 1,
      generation: 0,
      createdAt: now,
      updatedAt: now,
      audit: [
        {
          operationId: randomUUID(),
          actorId: "deterministic-engine",
          action: "followup",
          reason: procedure,
          at: now,
        },
      ],
    };
  putRequest(repo, r);
  return r;
}
export function procedurePool(
  s: Session,
  charId: string,
  procedure: string,
): DiceSpec {
  const ch = s.characters.find((c) => c.id === charId);
  if (!ch) throw Error("Select an actual character.");
  const m = mechanicalCharacter(ch),
    skill =
      procedure === "cold"
        ? "Endurance"
        : ["leeches-healing", "lice-healing"].includes(procedure)
          ? "Healing"
          : procedure === "clothes-repair"
            ? "Crafting"
            : "Survival",
    attribute =
      procedure === "cold"
        ? "strength"
        : ["leeches-healing", "lice-healing"].includes(procedure)
          ? "empathy"
          : procedure === "clothes-repair"
            ? "strength"
            : "wits";
  const base = m.attributes[attribute].current,
    trained = m.skills["skill-" + skill.toLowerCase()];
  if (base === null || trained === null || trained === undefined)
    throw Error(
      "Record actual " +
        (base === null
          ? attribute + " (attr-" + attribute + ")"
          : skill + " (skill-" + skill.toLowerCase() + ")") +
        " on this character’s sheet, then Recheck sheet and sources.",
    );
  return {
    kind: "pool",
    attribute,
    skill,
    base,
    skillDice: trained,
    gear: 0,
    artifacts: [],
  };
}
export function ensureStationaryRequests(
  repo: SqliteCampaignRepository,
  id: string,
) {
  const a = currentActivity(repo, id);
  if (!a || !isCompletionActivity(repo, a.id)) return;
  const s = repo.get(id)!.session,
    r = stationaryRules(repo, id);
  for (const assignment of a.assignments) {
    if (["Rest", "Sleep"].includes(assignment.activity)) {
      const ch = s.characters.find((c) => c.id === assignment.characterId)!;
      for (const attr of ["strength", "agility", "wits", "empathy"] as const)
        if (
          Number(ch.sheet?.[("attr-" + attr) as "attr-strength"]) === 0 &&
          !(
            attr === "wits" &&
            assignment.activity === "Sleep" &&
            ch.sheet?.["cond-sleepy"]
          )
        )
          queueProcedure(
            repo,
            id,
            a.id,
            ch.id,
            ("recovery-" + attr) as RollRequest["procedure"],
            { kind: "dice", expression: "D6" },
            [r.recovery],
          );
    }

    if (assignment.activity === "Sleep" && !usableCamp(s) && !occupiedCamp(s))
      queueProcedure(
        repo,
        id,
        a.id,
        assignment.characterId,
        "bare-sleep",
        procedurePool(s, assignment.characterId, "bare-sleep"),
        [r.sleep],
      );
  }
  const conditions = repo.db
    .prepare(
      "SELECT character_id FROM phase7_conditions WHERE campaign_id=? AND run_id=? AND condition_key='lice' AND json_extract(state_json,'$.status')='active'",
    )
    .all(id, testRun(repo, id)!.id);
  for (const condition of conditions)
    queueProcedure(
      repo,
      id,
      a.id,
      String(condition.character_id),
      "lice-healing",
      procedurePool(s, String(condition.character_id), "lice-healing"),
      r.camp,
    );
}
export function closeProcedureParents(
  repo: SqliteCampaignRepository,
  r: RollRequest,
) {
  if (!r.dependencyId) return;
  const parent = requests(repo, r.campaignId).find(
    (q) => q.id === r.dependencyId,
  );
  if (!parent) return;
  const children = requests(repo, r.campaignId).filter(
    (q) => q.dependencyId === parent.id && q.status !== "superseded",
  );
  if (
    children.length &&
    children.every((q) =>
      q.id === r.id ? r.status === "resolved" : q.status === "resolved",
    )
  ) {
    parent.status = "resolved";
    parent.revision++;
    putRequest(repo, parent);
    closeProcedureParents(repo, parent);
  }
}
export function finishStationary(
  repo: SqliteCampaignRepository,
  r: RollRequest,
  card: PendingDice,
  s: Session,
  successes: number,
) {
  const evidence = stationaryRules(repo, r.campaignId),
    dice = (p: RollRequest["procedure"], expr = "D6") =>
      queueProcedure(
        repo,
        r.campaignId,
        r.activityId,
        r.characterId,
        p,
        { kind: "dice", expression: expr },
        r.procedure === "camp" ? evidence.camp : [evidence.forage],
        r.id,
        ["camp-mishap", "camp-target"].includes(p),
      );
  const pool = (p: RollRequest["procedure"], char = r.characterId) => {
    let spec: DiceSpec | null = null,
      review: string | null = null;
    try {
      spec = procedurePool(s, char, p);
    } catch (e) {
      review = (e as Error).message;
    }
    const q = queueProcedure(
      repo,
      r.campaignId,
      r.activityId,
      char,
      p,
      spec,
      p === "cold"
        ? coldEvidence(repo, r.campaignId)
        : p === "lice-healing"
          ? evidence.camp
          : [evidence.forage],
      r.id,
    );
    if (review) {
      q.review = review;
      putRequest(repo, q);
    }
    return q;
  };
  const total =
    card.metadata.utility?.kind === "Custom"
      ? card.metadata.utility.total
      : null;
  if (r.procedure === "camp" && successes === 0) {
    dice("camp-mishap", "D66");
    r.status = "awaiting_followup_roll";
    r.review = null;
    r.final!.summary =
      "A less pleasant camp is established under the failed-camp rule; the hidden GM mishap remains pending.";
  } else if (r.procedure === "forage" && successes === 0) {
    dice("forage-mishap");
    r.status = "awaiting_followup_roll";
  } else if (r.procedure === "camp-mishap") {
    const kind = campMishap(total!);
    r.final!.summary = "Make Camp mishap: " + kind.replaceAll("-", " ") + ".";
    if (["lice", "lost-gear", "broken-gear"].includes(kind)) {
      dice("camp-target", "D" + Math.max(2, s.characters.length));
      r.status = "awaiting_followup_roll";
    }
    if (["downpour", "fire-dies"].includes(kind)) {
      for (const ch of s.characters) pool("cold", ch.id);
      r.status = "awaiting_followup_roll";
    }
  } else if (r.procedure === "camp-target") {
    const parent = requests(repo, r.campaignId).find(
      (q) => q.id === r.dependencyId,
    )!;
    const parentCard = s.dice?.find((c) => c.id === parent.savedRollId),
      v = parentCard?.metadata.utility;
    const target =
      s.characters.length === 1 ? s.characters[0] : s.characters[total! - 1];
    if (!target)
      throw Error("Random campsite target is outside the current party.");
    r.final!.summary = "Random campsite target: " + target.name;
    if (v?.kind === "Custom" && campMishap(v.total) === "lice") {
      pool("lice-healing", target.id);
      r.status = "awaiting_followup_roll";
    }
  } else if (r.procedure === "forage-mishap") {
    const kind = forageMishap(total!);
    r.final!.summary = "Foraging mishap: " + kind.replaceAll("-", " ") + ".";
    if (total === 2) {
      pool("leeches-healing");
      r.status = "awaiting_followup_roll";
    }
    if (total === 3) {
      dice("forage-duration");
      r.status = "awaiting_followup_roll";
    }
    if (total === 4) {
      pool("cold");
      pool("clothes-repair");
      r.status = "awaiting_followup_roll";
    }
  } else if (r.procedure === "bare-sleep") {
    pool("cold");
    r.status = "awaiting_followup_roll";
    r.final!.summary = successes
      ? "Suitable bare-ground sleeping spot found; cold check remains."
      : "No suitable bare-ground sleep; cold check remains.";
  } else if (r.procedure === "lice-healing")
    r.final!.summary = successes
      ? "Lice treated; sleep restriction ends."
      : "Lice remain; daily damage and sleep restriction persist.";
  else if (r.procedure === "leeches-healing")
    r.final!.summary = successes
      ? "Leeches removed without further damage."
      : "Leeches removed; one further Strength damage.";
  else if (r.procedure === "cold")
    r.final!.summary = successes
      ? "Cold exposure resisted."
      : "Cold: one damage to Strength and Wits; recovery is blocked until warmed.";
  else if (r.procedure === "clothes-repair")
    r.final!.summary = successes
      ? "Torn clothes repaired."
      : "Clothes remain torn; cold protection is not restored.";
  else if (r.procedure === "forage-duration")
    r.final!.summary = "Sprained ankle: RUN is slow for " + total + " days.";
  if (r.procedure.startsWith("daily-"))
    r.final!.summary =
      "Daily " +
      r.procedure.slice(6) +
      " resource die: " +
      total +
      ". Depletion commits with the quarter.";
  if (r.status === "resolved") closeProcedureParents(repo, r);
}

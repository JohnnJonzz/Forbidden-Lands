import { isDeepStrictEqual } from "node:util";
import type { RollRequest, DiceSpec } from "../../lib/gameplay-rolls";
import type { Session } from "../../lib/types";
import type { SqliteCampaignRepository } from "../sqlite";
import { procedurePool } from "./stationary-procedures";
import { coldEvidence } from "./cold-rules";
import { RollError } from "./roll-errors";
export function followupSpec(
  repo: SqliteCampaignRepository,
  r: RollRequest,
  s: Session,
): DiceSpec {
  if (r.procedure === "cold") coldEvidence(repo, r.campaignId);
  const base = procedurePool(s, r.characterId, r.procedure);
  if (base.kind !== "pool") return base;
  for (const m of r.scopedModifiers ?? []) {
    if (m.itemId) {
      const item = s.characters
        .find((c) => c.id === r.characterId)
        ?.sheet?.gear?.find((g) => g.itemId === m.itemId);
      if (!item || !item.item?.trim() || Number(item.quantity ?? 1) <= 0)
        throw new RollError(
          "equipment_unavailable",
          "The authorized protective item is no longer in this character’s inventory.",
          "Restore the actual item or clear/review the modifier before rolling.",
        );
    }
    const key =
      m.dice === "base" ? "base" : m.dice === "skill" ? "skillDice" : "gear";
    base[key] += m.value;
  }
  if (
    base.base < 0 ||
    base.gear < 0 ||
    base.base > 100 ||
    base.gear > 100 ||
    Math.abs(base.skillDice) > 100
  )
    throw Error("Authorized modifier exceeds the supported pool bounds.");
  return base;
}
export function samePool(a: DiceSpec | null, b: DiceSpec | null) {
  return isDeepStrictEqual(a, b);
}

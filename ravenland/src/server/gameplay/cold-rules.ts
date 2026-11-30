import type { SqliteCampaignRepository } from "../sqlite";
import { rollRules } from "./roll-rules";
import { citation } from "../combat/sources";
export function coldEvidence(repo: SqliteCampaignRepository, id: string) {
  const rules = rollRules(repo, id);
  return [
    rules.find(
      /ENDUR\s*ANCE.*regularly.*colder/i,
      "Cold exposure and Endurance",
    ),
    rules.find(
      /Extra protection.*blanket.*Gear Dice.*fail your roll.*COLD/i,
      "Cold protection, failure and recovery",
    ),
    rules.find(
      /ENDURANCE\s*\(STRENGTH\).*bitter cold/i,
      "Endurance Strength attribute",
    ),
    rules.find(
      /Modifications only ever affect Skill Dice/i,
      "Skill Dice modifications",
    ),
    rules.find(/ONLY ONCE.*push your roll once/i, "Push once and consequences"),
  ].map(citation);
}

import type { SqliteCampaignRepository } from "../sqlite";
import { rollRules, sprainEvidence } from "./roll-rules";
import { citation } from "../combat/sources";
export function stationaryRules(repo: SqliteCampaignRepository, id: string) {
  if (
    repo.db
      .prepare(
        "SELECT 1 FROM applicable_curated_rules WHERE campaign_id=? AND document_type='House Rule' AND (lower(override_scope) LIKE '%rest%' OR lower(override_scope) LIKE '%sleep%' OR lower(override_scope) LIKE '%recovery%' OR lower(override_scope) LIKE '%cold%' OR lower(override_scope) LIKE '%consum%' OR lower(override_scope) LIKE '%injur%' OR lower(override_scope) LIKE '%daily%')",
      )
      .get(id)
  )
    throw Error(
      "Review the scoped stationary house rule before applying official activity consequences.",
    );
  const r = rollRules(repo, id);
  const forage = r.find(
    /FOR\s*AGING MISHAPS.*Poisonous.*Potency of 3.*Leeches.*Sprained.*Torn.*Savage.*Persistent/i,
    "complete Foraging Mishaps",
  );
  const camp1 = r.find(
    /MAKING CAMP MISHAPS.*11\s*[–−-]\s*13.*Spoiled.*14\s*[–−-]\s*16.*Rotten.*41\s*[–−-]\s*42.*Fire!/i,
    "first Make Camp mishap table",
  );
  const camp2 = r.find(
    /43\s*[–−-]\s*45.*Ants.*46\s*[–−-]\s*51.*Lice.*64\s*[–−-]\s*66.*Broken/i,
    "second Make Camp mishap table",
  );
  const recovery = r.find(
    /recover all.*remaining lost attribute points.*RESTING.*SLEEPING/i,
    "Rest recovery",
  );
  const conditions = r.find(
    /HUNGRY.*THIRSTY.*SLEEPY.*COLD.*After a day without food/i,
    "daily conditions",
  );
  const cold = r.find(
    /immediately take one point of dam.*Strength and Wits/i,
    "cold damage",
  );
  const sleep = r.find(
    /SLEEP also counts as REST.*BARE GROUND|BARE GROUND.*SLEEP also counts as REST/i,
    "Sleep and bare ground",
  );
  if (
    !/still set up a camp.*REST and SLEEP/i.test(camp2.text) ||
    !/No one.*SLEEP.*new campsite/i.test(camp1.text) ||
    !/removed by making a.*HEALING.*another point.*get them off anyway/i.test(
      forage.text,
    )
  )
    throw Error(
      "The indexed Handbook does not verify the supported stationary procedures.",
    );
  sprainEvidence(repo, id);
  return {
    forage: citation(forage),
    camp: [citation(camp1), citation(camp2)],
    recovery: citation(recovery),
    conditions: citation(conditions),
    cold: citation(cold),
    sleep: citation(sleep),
  };
}
export const campMishap = (v: number) => {
  if (!Number.isInteger(v) || v % 10 < 1 || v % 10 > 6 || v < 11 || v > 66)
    throw Error("A genuine D66 result is required.");
  return v <= 13
    ? "spoiled-water"
    : v <= 16
      ? "rotten-food"
      : v <= 25
        ? "bad-campsite"
        : v <= 32
          ? "downpour"
          : v <= 36
            ? "fire-dies"
            : v <= 42
              ? "fire"
              : v <= 45
                ? "ants"
                : v <= 51
                  ? "lice"
                  : v <= 54
                    ? "mosquitoes"
                    : v <= 56
                      ? "savage-animal"
                      : v <= 63
                        ? "lost-gear"
                        : "broken-gear";
};
export const forageMishap = (v: number) => {
  if (!Number.isInteger(v) || v < 1 || v > 6)
    throw Error("A genuine D6 result is required.");
  return [
    "poisonous-vegetables",
    "leeches",
    "sprained-ankle",
    "torn-clothes",
    "savage-animal",
    "persistent-animal",
  ][v - 1];
};

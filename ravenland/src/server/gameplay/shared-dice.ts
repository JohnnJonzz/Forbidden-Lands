import {simpleMode} from "./simple-mode";
import { retireSatisfiedDailyRequests } from "./resource-reconciliation";
import { sharedSatisfied, satisfySharedNeed } from "./shared-store";
import { RollError } from "./roll-errors";
import type { SqliteCampaignRepository } from "../sqlite";
import type { Session } from "../../lib/types";
import type { PendingDice } from "../../lib/dice/schema";
import { testRun } from "./test-runs";
import { rollRules } from "./roll-rules";
export function resourceSpec(
  repo: SqliteCampaignRepository,
  id: string,
  s: Session,
  char: string,
  resource: string,
) {
  const die = s.characters.find((c) => c.id === char)?.sheet?.[
    ("res-" + resource) as "res-food"
  ];
  if (!/^D(6|8|10|12)$/.test(String(die)))
    throw new RollError(
      "resource_exhausted",
      "This resource is exhausted or its actual die is missing.",
      "Choose a declared provision or explicitly record an unmet need.",
    );
  if (
    ["food", "water"].includes(resource) &&
    sharedSatisfied(repo, id, testRun(repo, id)!.id, char, resource)
  )
    throw new RollError(
      "resource_already_recorded",
      "This daily resource was already consumed today.",
      "Use the saved result in shared history; do not repeat consumption.",
    );
  if (!simpleMode(repo,id)) rollRules(repo, id).find(
    /Resource Die.*1 or 2.*decrease.*one step/i,
    "Resource dice",
  );
  return { kind: "dice" as const, expression: String(die) };
}
export function consumeResource(
  repo: SqliteCampaignRepository,
  id: string,
  s: Session,
  card: PendingDice,
  resource: string,
) {
  const ch = s.characters.find((c) => c.id === card.characterId)!;
  const key = ("res-" + resource) as "res-food",
    before = ch.sheet![key],
    u = card.metadata.utility;
  if (u?.kind !== "Custom")
    throw Error("Resource roll is missing its authoritative saved faces.");
  const sides = ["None", "D6", "D8", "D10", "D12"],
    after =
      u.total <= 2
        ? sides[Math.max(0, sides.indexOf(String(before)) - 1)]
        : String(before);
  ch.sheet![key] = after;
  card.phase7!.resource = resource as "food";
  card.phase7!.label = resource;
  if (["food", "water"].includes(resource)) {
    satisfySharedNeed(repo, id, testRun(repo, id)!.id, ch.id, resource);
    const condition = resource === "food" ? "cond-hungry" : "cond-thirsty";
    ch.sheet![condition] = false;
    repo.db
      .prepare(
        "INSERT INTO phase7_shared_consumption VALUES (?,?,?,?,?,?,?) ON CONFLICT(campaign_id,run_id,date,character_id,resource) DO UPDATE SET receipt_id=excluded.receipt_id,details=excluded.details",
      )
      .run(
        id,
        testRun(repo, id)!.id,
        s.campaign.date,
        ch.id,
        resource,
        card.id,
        JSON.stringify({
          before,
          after,
          exhausted: after === "None",
          status: "satisfied",
        }),
      );
    retireSatisfiedDailyRequests(repo, id, s, "resource-service");
    repo.db
      .prepare(
        "UPDATE phase7_conditions SET state_json=json_set(state_json,'$.status','cleared') WHERE campaign_id=? AND run_id=? AND character_id=? AND condition_key=?",
      )
      .run(
        id,
        testRun(repo, id)!.id,
        ch.id,
        resource === "food" ? "hunger" : "thirst",
      );
  }
}

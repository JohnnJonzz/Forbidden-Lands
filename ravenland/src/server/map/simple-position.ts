import type { SqliteCampaignRepository } from "../sqlite";
import type { Session } from "../../lib/types";
import { SqliteMapStore } from "./store";
// Called only inside an authorized, audited Simplified AI GM transaction.
// A Table GM placement is not a completed journey and spends no time.
export function placeSimpleParty(
  repo: SqliteCampaignRepository,
  s: Session,
  target: string,
) {
  if (!repo.db.isTransaction)
    throw Error("Map placement requires a transaction.");
  const hex = new SqliteMapStore(repo).lookup(target);
  if (!hex) throw Error("Choose a hex on the authoritative existing map.");
  Object.assign(s.campaign, {
    hex: hex.coordinate,
    location: hex.printedFeatures[0] || hex.coordinate,
    terrain: hex.terrain || "",
  });
}

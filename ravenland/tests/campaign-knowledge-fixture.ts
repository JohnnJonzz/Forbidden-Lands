import { join } from "node:path";
import { sharedFixture } from "./shared-play-fixture";
import { adoptGMFoundation } from "../scripts/phase7-gm-foundation";
import { adoptCampaignKnowledge } from "../scripts/phase7-campaign-knowledge";
export async function knowledgeFixture(directory?: string) {
  const f = await sharedFixture(directory);
  adoptGMFoundation(f.p.root, join(f.root, "backup"));
  adoptCampaignKnowledge(f.p.root, join(f.root, "backup"));
  return f;
}

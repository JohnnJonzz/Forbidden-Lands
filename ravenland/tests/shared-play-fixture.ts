import { join } from "node:path";
import { stationaryFixture } from "./phase7c-fixture";
import { backupCampaign } from "../scripts/phase7-backup";
import { adoptSharedPlay } from "../scripts/phase7-shared-play";
export async function sharedFixture(directory?: string) {
  const f = await stationaryFixture(directory);
  await backupCampaign({
    database: f.p.database,
    output: join(f.root, "backup"),
    assets: { profile: f.p.root },
    quiesced: true,
  });
  adoptSharedPlay(f.p.root, join(f.root, "backup"));
  return f;
}

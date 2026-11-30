import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { adoptSharedPlay } from "./phase7-shared-play";
import { readProfile, profileFile } from "../src/server/gameplay/profile";
import { SqliteCampaignRepository } from "../src/server/sqlite";
import { sharedEnabled } from "../src/server/gameplay/shared-store";
export function adoptGMFoundation(directory: string, backup: string) {
  const file = profileFile(resolve(directory)),
    p = readProfile(file),
    check = new SqliteCampaignRepository(p.database, { readOnly: true });
  try {
    if (!sharedEnabled(check, p.campaignId))
      throw Error("First adopt the existing Phase 7.0C.2 shared-play profile.");
  } finally {
    check.close();
  }
  // Reuse the existing hash-verified stopped-backup check; existing adoption is idempotent.
  adoptSharedPlay(directory, backup);
  const repo = new SqliteCampaignRepository(p.database);
  try {
    repo.db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !repo.db
          .prepare("SELECT 1 FROM sqlite_master WHERE name='phase7_gm_turns'")
          .get()
      ) {
        repo.db.exec(
          readFileSync(
            resolve("src/server/gameplay/migrations/006_shared_gm.sql"),
            "utf8",
          ),
        );
        repo.db
          .prepare("INSERT INTO phase7_schema_migrations VALUES (?,?)")
          .run("006_shared_gm", new Date().toISOString());
      }
      repo.db
        .prepare("INSERT OR IGNORE INTO phase7_gm_settings VALUES (?,?)")
        .run(p.campaignId, new Date().toISOString());
      repo.db.exec("COMMIT");
      return {
        milestone: "7.1A",
        campaignId: p.campaignId,
        sessionReplaced: false,
        clockAdvanced: false,
        historicalRollsReplayed: false,
      };
    } catch (e) {
      repo.db.exec("ROLLBACK");
      throw e;
    }
  } finally {
    repo.close();
  }
}
if (process.argv[1]?.endsWith("phase7-gm-foundation.ts"))
  try {
    const args = process.argv.slice(2);
    if (
      args.length !== 4 ||
      args[0] !== "--directory" ||
      args[2] !== "--backup"
    )
      throw Error(
        "Use --directory <existing-shared-profile> --backup <verified-stopped-backup>.",
      );
    console.log(JSON.stringify(adoptGMFoundation(args[1], args[3])));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }

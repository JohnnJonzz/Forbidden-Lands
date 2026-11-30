import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { adoptGMFoundation } from "./phase7-gm-foundation";
import { readProfile, profileFile } from "../src/server/gameplay/profile";
import { SqliteCampaignRepository } from "../src/server/sqlite";
import { gmEnabled } from "../src/server/gameplay/gm-turns";
export function adoptCampaignKnowledge(directory: string, backup: string) {
  const file = profileFile(resolve(directory)),
    p = readProfile(file),
    check = new SqliteCampaignRepository(p.database, { readOnly: true });
  try {
    if (!gmEnabled(check, p.campaignId))
      throw Error("First adopt the existing Phase 7.1A shared GM profile.");
  } finally {
    check.close();
  }
  // Reuse the existing hash-verified stopped-backup check; existing adoption is idempotent.
  adoptGMFoundation(directory, backup);
  const repo = new SqliteCampaignRepository(p.database);
  try {
    repo.db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !repo.db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE name='phase7_knowledge_settings'",
          )
          .get()
      ) {
        repo.db.exec(
          readFileSync(
            resolve(
              "src/server/gameplay/migrations/007_campaign_knowledge.sql",
            ),
            "utf8",
          ),
        );
        repo.db
          .prepare("INSERT INTO phase7_schema_migrations VALUES (?,?)")
          .run("007_campaign_knowledge", new Date().toISOString());
      }
      repo.db
        .prepare("INSERT OR IGNORE INTO phase7_knowledge_settings VALUES (?,?)")
        .run(p.campaignId, new Date().toISOString());
      repo.db.exec("COMMIT");
      return {
        milestone: "7.1B",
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
if (process.argv[1]?.endsWith("phase7-campaign-knowledge.ts"))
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
    console.log(JSON.stringify(adoptCampaignKnowledge(args[1], args[3])));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }

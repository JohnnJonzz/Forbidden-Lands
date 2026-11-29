import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SqliteCampaignRepository } from "../sqlite";
import { requireProfile } from "./profile";
export function hasCompletion(repo: SqliteCampaignRepository) {
  return !!repo.db
    .prepare("SELECT 1 FROM sqlite_master WHERE name='phase7_completions'")
    .get();
}
export function upgradeCompletion(
  repo: SqliteCampaignRepository,
  file: string,
) {
  const p = requireProfile(repo, file);
  repo.db.exec("BEGIN IMMEDIATE");
  try {
    const old = hasCompletion(repo);
    if (!old) {
      repo.db.exec(
        readFileSync(
          resolve(
            "src/server/gameplay/migrations/004_stationary_completion.sql",
          ),
          "utf8",
        ),
      );
      repo.db
        .prepare(
          "INSERT INTO phase7_quarter_settings(campaign_id,auto_complete) VALUES (?,0)",
        )
        .run(p.campaignId);
      repo.db
        .prepare("INSERT INTO phase7_schema_migrations VALUES (?,?)")
        .run("004_stationary_completion", new Date().toISOString());
    }
    repo.db.exec("COMMIT");
    return {
      version: "7.0C",
      applied: !old,
      historicalEffectsApplied: false,
      clockAdvanced: false,
    };
  } catch (e) {
    repo.db.exec("ROLLBACK");
    throw e;
  }
}

export function isCompletionActivity(
  repo: SqliteCampaignRepository,
  activityId: string,
) {
  return (
    hasCompletion(repo) &&
    !!repo.db
      .prepare("SELECT 1 FROM phase7_quarter_enrollment WHERE activity_id=?")
      .get(activityId)
  );
}

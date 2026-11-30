import { readFileSync, realpathSync } from "node:fs";
import { resolve, join, sep } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  readProfile,
  profileFile,
  requireProfile,
} from "../src/server/gameplay/profile";
import { SqliteCampaignRepository } from "../src/server/sqlite";
export function adoptSharedPlay(directory: string, backupDirectory: string) {
  const file = profileFile(resolve(directory)),
    p = readProfile(file),
    backupRoot = realpathSync(backupDirectory),
    manifest = JSON.parse(
      readFileSync(join(backupRoot, "backup-manifest.json"), "utf8"),
    );
  if (!manifest.hashes?.["campaign.sqlite"])
    throw Error("The backup must include a verified database snapshot.");
  if (
    manifest.format !== "ravenland-stopped-campaign-backup" ||
    !manifest.quiesced ||
    realpathSync(manifest.database) !== p.database
  )
    throw Error(
      "Use a verified stopped backup of this exact existing profile.",
    );
  for (const [relative, hash] of Object.entries(manifest.hashes)) {
    const path = realpathSync(join(backupRoot, relative));
    if (
      !path.startsWith(backupRoot + sep) ||
      createHash("sha256").update(readFileSync(path)).digest("hex") !== hash
    )
      throw Error("Backup verification failed.");
  }
  const check = new DatabaseSync(join(backupRoot, "campaign.sqlite"), {
    readOnly: true,
  });
  const saved = check
    .prepare("SELECT public_state FROM campaigns WHERE id=?")
    .get(p.campaignId);
  check.close();
  const repo = new SqliteCampaignRepository(p.database);
  try {
    requireProfile(repo, file);
    const row = repo.db
      .prepare("SELECT public_state FROM campaigns WHERE id=?")
      .get(p.campaignId);
    if (!saved || saved.public_state !== row?.public_state)
      throw Error(
        "Campaign changed since backup. Stop the server and take a fresh backup before adoption.",
      );
    repo.db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !repo.db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE name='phase7_shared_mode'",
          )
          .get()
      ) {
        repo.db.exec(
          readFileSync(
            resolve("src/server/gameplay/migrations/005_shared_play.sql"),
            "utf8",
          ),
        );
        repo.db
          .prepare("INSERT INTO phase7_schema_migrations VALUES (?,?)")
          .run("005_shared_play", new Date().toISOString());
      }
      repo.db
        .prepare("INSERT OR IGNORE INTO phase7_shared_mode VALUES (?,?,?,?)")
        .run(
          p.campaignId,
          JSON.stringify(
            repo.get(p.campaignId)!.session.dice?.map((d) => d.id) ?? [],
          ),
          backupRoot,
          new Date().toISOString(),
        );
      repo.db.exec("COMMIT");
      return {
        sharedPlay: true,
        campaignId: p.campaignId,
        historicalRollsReplayed: false,
        clockAdvanced: false,
      };
    } catch (e) {
      repo.db.exec("ROLLBACK");
      throw e;
    }
  } finally {
    repo.close();
  }
}
if (process.argv[1]?.endsWith("phase7-shared-play.ts")) {
  try {
    const args = process.argv.slice(2);
    if (
      args.length !== 4 ||
      args[0] !== "--directory" ||
      args[2] !== "--backup"
    )
      throw Error(
        "Use --directory <existing-profile> --backup <verified-stopped-backup>.",
      );
    console.log(JSON.stringify(adoptSharedPlay(args[1], args[3])));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}

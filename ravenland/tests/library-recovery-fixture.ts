import { unlinkSync } from "node:fs";
import { join } from "node:path";
import { simpleFixture } from "./simple-gameplay-fixture";
import { CompendiumStore } from "../src/server/compendium/store";
import { backupCampaign } from "../scripts/phase7-backup";
import { profileFile } from "../src/server/gameplay/profile";
export async function recoveryFixture() {
  const f = await simpleFixture();
  for (const r of f.repo.db
    .prepare("SELECT storage_key FROM source_documents")
    .all())
    unlinkSync(join(f.p.sourcebooks, String(r.storage_key)));
  f.repo.db.exec(
    "DELETE FROM campaign_sourcebooks;DELETE FROM shared_sourcebooks;DELETE FROM source_documents;",
  );
  f.old.repo.db
    .prepare("UPDATE source_documents SET visibility='Public Rules'")
    .run();
  f.old.repo.db
    .prepare(
      "INSERT OR IGNORE INTO shared_sourcebooks SELECT id FROM source_documents",
    )
    .run();
  const store = new CompendiumStore(f.old.repo),
    rule = store.save(f.old.id, {
      title: "Pushing a Roll — coppermoon campaign rule",
      topic: "House Rules",
      documentType: "House Rule",
      visibility: "Player Visible",
      body: "# Pushing a Roll\n\nCampaign house rule: coppermoon players announce a blue lantern before pushing a roll. Eligible dice otherwise follow the original rule.\n\n## Scope\nThis custom announcement changes no dice or attributes automatically.",
      sourceReference: "Table GM test procedure, section Push",
      overrideScope: "Pushing a Roll",
      primaryTopic: "Pushing a Roll",
      tags: ["coppermoon", "push"],
      description: "Synthetic approved custom procedure for recovery tests.",
    });
  const hidden = store.save(f.old.id, {
    title: "SecretGMTestRule",
    topic: "Other",
    documentType: "Official Rules Summary",
    visibility: "GM Only",
    body: "# Private\n\nHIDDEN_RECOVERY_GM_MARKER",
    sourceReference: "Private reference",
    overrideScope: "",
  });
  const options = {
    database: f.old.p.database,
    sourcebooks: f.old.p.sourcebooks,
    sourceCampaign: f.old.id,
    directory: f.p.root,
  };
  async function backup() {
    const output = join(f.root, "destination-backup");
    await backupCampaign({
      database: f.p.database,
      output,
      assets: {
        images: f.p.images,
        sourcebooks: f.p.sourcebooks,
        manifest: profileFile(f.p.root),
      },
      quiesced: true,
    });
    return output;
  }
  return { ...f, options, rule, hidden, backup };
}

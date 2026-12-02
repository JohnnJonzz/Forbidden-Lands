import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { ImageLibrary } from "../src/server/images/library";
import { knowledgeFixture } from "./campaign-knowledge-fixture";
import { createCleanCampaign } from "../scripts/phase7-clean";
import { SqliteCampaignRepository } from "../src/server/sqlite";
import { readProfile, profileFile } from "../src/server/gameplay/profile";
export async function simpleFixture() {
  const root = mkdtempSync(join(tmpdir(), "raven-simple-"));
  mkdirSync(join(root, "source"));
  const old = await knowledgeFixture(join(root, "source"));
  const bytes = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "#334433" },
  })
    .png()
    .toBuffer();
  await new ImageLibrary(old.repo, old.p.images).upload(
    old.id,
    { bytes, type: "image/png", name: "A forest trail" },
    "Scene",
  );
  old.plan();
  const before = structuredClone(old.repo.get(old.id));
  const report = await createCleanCampaign(
    old.p.root,
    join(root, "clean"),
    join(root, "backup"),
  );
  assert.deepEqual(old.repo.get(old.id), before);
  const p = readProfile(report.profile),
    repo = new SqliteCampaignRepository(p.database),
    id = p.campaignId,
    file = profileFile(p.root),
    principal = {
      mode: "trusted-local" as const,
      playerId: "trusted-local",
      grants: [
        {
          campaignId: id,
          characterIds: repo.get(id)!.session.characters.map((c) => c.id),
        },
      ],
    };
  // Fixture source assigns another controller; this disposable profile uses the actual local controller for acceptance.
  repo.db.prepare("DELETE FROM table_gm_settings WHERE campaign_id=?").run(id);
  return {
    root,
    old,
    report,
    p,
    repo,
    id,
    file,
    principal,
    actor: repo.get(id)!.session.characters[0].id,
    close() {
      repo.close();
      old.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

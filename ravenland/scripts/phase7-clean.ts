import { loadEnvConfig } from "@next/env";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { createSyntheticProfile } from "./phase7-setup";
import { readProfile, profileFile } from "../src/server/gameplay/profile";
import { SqliteCampaignRepository } from "../src/server/sqlite";
import { writeStationarySession } from "../src/server/gameplay/completion";
import { sessionSchema } from "../src/lib/validation";
import { preparePhase7Map } from "../src/server/gameplay/prepare-map";
import { backupCampaign } from "./phase7-backup";
// Explicit local administrator operation; never called from an unauthenticated HTTP endpoint.
export async function createCleanCampaign(
  from: string,
  directory: string,
  backup: string,
) {
  const source = readProfile(profileFile(resolve(from))),
    destination = resolve(directory);
  if (destination === source.root || destination.startsWith(source.root + sep))
    throw Error(
      "The clean profile must be outside the existing profile directory.",
    );
  if (existsSync(destination))
    throw Error(
      "Choose a new empty private profile path; existing data is never overwritten.",
    );
  await backupCampaign({
    database: source.database,
    output: resolve(backup),
    assets: {
      images: source.images,
      sourcebooks: source.sourcebooks,
      manifest: profileFile(source.root),
    },
    quiesced: true,
  });
  const old = new SqliteCampaignRepository(source.database, { readOnly: true });
  let p: ReturnType<typeof createSyntheticProfile> | undefined;
  try {
    old.db.exec("BEGIN");
    const original = old.get(source.campaignId)!.session;
    const hasCheckpoint = !!old.db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='phase7_test_runs'")
      .get();
    const raw = hasCheckpoint
      ? old.db
          .prepare(
            "SELECT checkpoint_json FROM phase7_test_runs WHERE campaign_id=?",
          )
          .get(source.campaignId)?.checkpoint_json
      : null;
    const checkpoint = raw
      ? sessionSchema.parse(JSON.parse(String(raw)))
      : null;
    const templates = checkpoint?.characters ?? original.characters;
    if (
      templates.length !== 4 ||
      !["Grogahx", "Edrus", "Elyanna", "Rose Underbough"].every((n) =>
        templates.some((c) => c.name === n),
      )
    )
      throw Error(
        "The source must contain the four named synthetic test characters.",
      );
    p = createSyntheticProfile(destination);
    const repo = new SqliteCampaignRepository(p.database);
    try {
      if (!old.db.prepare("SELECT 1 FROM geography_hexes LIMIT 1").get())
        await preparePhase7Map(repo, profileFile(p.root));
      repo.db.exec("BEGIN IMMEDIATE");
      for (const file of readdirSync(resolve("src/server/gameplay/migrations"))
        .sort()
        .filter((f) => /^00[2-9]_.*\.sql$/.test(f))) {
        repo.db.exec(
          readFileSync(resolve("src/server/gameplay/migrations", file), "utf8"),
        );
        repo.db
          .prepare("INSERT INTO phase7_schema_migrations VALUES (?,?)")
          .run(file.replace(/\.sql$/, ""), new Date().toISOString());
      }
      const now = new Date().toISOString(),
        run = randomUUID();
      repo.db
        .prepare("INSERT INTO phase7_test_runs VALUES (?,?,NULL,?)")
        .run(p.campaignId, run, now);
      repo.db
        .prepare("INSERT INTO phase7_quarter_settings VALUES (?,0,NULL)")
        .run(p.campaignId);
      repo.db
        .prepare("INSERT INTO phase7_shared_mode VALUES (?,'[]',?,?)")
        .run(p.campaignId, resolve(backup), now);
      for (const table of ["phase7_gm_settings", "phase7_knowledge_settings"])
        repo.db
          .prepare(`INSERT INTO ${table} VALUES (?,?)`)
          .run(p.campaignId, now);
      repo.db
        .prepare("INSERT INTO application_meta VALUES (?,?)")
        .run("phase72:" + p.campaignId, "simple-ai-gm");
      const s = repo.get(p.campaignId)!.session;
      s.characters = structuredClone(templates);
      for (const ch of s.characters) {
        const sh = (ch.sheet ??= {});
        for (const attr of [
          "strength",
          "agility",
          "wits",
          "empathy",
        ] as const) {
          const key = ("attr-" + attr) as "attr-strength";
          const max =
            sh[(key + "-regular") as "attr-strength-regular"] ??
            String(ch[attr]);
          sh[key] = String(max);
          sh[(key + "-regular") as "attr-strength-regular"] = String(max);
        }
        for (const key of Object.keys(sh).filter((k) => k.startsWith("cond-")))
          (sh as Record<string, unknown>)[key] = false;
        sh.injuries = [];
        sh.creatures = [];
        if (!checkpoint) {
          sh.gear = [];
          sh.weapons = [];
          for (const k of Object.keys(sh).filter((k) =>
            /^(armor-|helmet-|helm-|coin-)/.test(k),
          ))
            delete (sh as Record<string, unknown>)[k];
          sh["res-food"] = "D8";
          sh["res-water"] = "D8";
          sh["res-arrows"] = "None";
          sh["res-torches"] = "None";
          sh.willpower = "0";
        }
      }
      Object.assign(s.campaign, {
        name: "Clean AI GM Test Campaign (synthetic)",
        date: "1st Springrise, 1165",
        quarter: "Morning",
        hex: "V09",
        location: "V09",
        terrain: "Dark Forest",
        weather: "Clear — synthetic starting weather",
        objective: "Explore the Ravenlands together.",
      });
      s.messages = [];
      s.journal = [];
      s.dice = [];
      s.calendarState = {
        anchorDate: s.campaign.date,
        anchorQuarter: "Morning",
        elapsedQuarters: 0,
      };
      // Copy only reusable reference data, never campaign state, memory, chat or private GM notes.
      const copy = (table: string, rows: Record<string, any>[]) => {
        for (const row of rows) {
          const cols = Object.keys(row);
          repo.db
            .prepare(
              `INSERT INTO ${table} (${cols.map((k) => '"' + k + '"').join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
            )
            .run(...cols.map((k) => row[k]));
        }
      };
      for (const table of [
        "geography_hexes",
        "geography_edges",
        "geography_meta",
      ])
        copy(table, old.db.prepare(`SELECT * FROM ${table}`).all());
      const hex = repo.db
        .prepare(
          "SELECT public_data FROM geography_hexes WHERE coordinate='V09'",
        )
        .get();
      if (!hex)
        throw Error(
          "V09 is absent from the existing authoritative map. Import that map before creating the clean campaign.",
        );
      const geo = JSON.parse(String(hex.public_data));
      s.campaign.terrain = geo.terrain ?? "Dark Forest";
      s.campaign.location = geo.printedFeatures?.[0] ?? "V09";
      const docs = old.db
        .prepare(
          "SELECT * FROM accessible_source_documents WHERE campaign_id=?",
        )
        .all(source.campaignId);
      for (const row of docs) {
        copy("source_documents", [{ ...row, campaign_id: p.campaignId }]);
        const link = old.db
          .prepare(
            "SELECT applicable FROM campaign_sourcebooks WHERE campaign_id=? AND document_id=?",
          )
          .get(source.campaignId, row.id);
        if (link)
          repo.db
            .prepare("INSERT INTO campaign_sourcebooks VALUES (?,?,?)")
            .run(p.campaignId, row.id, link.applicable);
        copy(
          "source_chunks",
          old.db
            .prepare("SELECT * FROM source_chunks WHERE document_id=?")
            .all(row.id),
        );
      }
      // Preserve the recovered Rules Library too; campaign memory stays empty.
      const curated = old.db
        .prepare(
          "SELECT d.* FROM curated_rules d WHERE d.campaign_id=? OR EXISTS(SELECT 1 FROM campaign_curated_rules l WHERE l.document_id=d.id AND l.campaign_id=?)",
        )
        .all(source.campaignId, source.campaignId);
      for (const row of curated) {
        copy("curated_rules", [{ ...row, campaign_id: p.campaignId }]);
        copy(
          "curated_rule_sections",
          old.db
            .prepare("SELECT * FROM curated_rule_sections WHERE document_id=?")
            .all(row.id),
        );
        if (row.document_type === "House Rule")
          repo.db
            .prepare("INSERT INTO campaign_curated_rules VALUES (?,?,0)")
            .run(p.campaignId, row.id);
      }
      for (const row of docs)
        if (
          old.db
            .prepare("SELECT 1 FROM shared_sourcebooks WHERE document_id=?")
            .get(row.id)
        )
          repo.db
            .prepare("INSERT OR IGNORE INTO shared_sourcebooks VALUES (?)")
            .run(row.id);
      const images = old.db
        .prepare("SELECT * FROM campaign_images WHERE campaign_id=?")
        .all(source.campaignId);
      for (const row of images) {
        copy(
          "image_assets",
          old.db
            .prepare("SELECT * FROM image_assets WHERE id=?")
            .all(row.image_id),
        );
        copy("campaign_images", [{ ...row, campaign_id: p.campaignId }]);
      }
      // Explicit shared images are already library-visible, never copy another campaign's private memberships.
      for (const row of old.db.prepare("SELECT * FROM shared_images").all()) {
        if (
          !repo.db
            .prepare("SELECT 1 FROM image_assets WHERE id=?")
            .get(row.image_id)
        )
          copy(
            "image_assets",
            old.db
              .prepare("SELECT * FROM image_assets WHERE id=?")
              .all(row.image_id),
          );
        copy("shared_images", [row]);
      }
      copy(
        "table_gm_settings",
        old.db
          .prepare("SELECT * FROM table_gm_settings WHERE campaign_id=?")
          .all(source.campaignId)
          .map((r) => ({ ...r, campaign_id: p!.campaignId })),
      );
      writeStationarySession(repo, p.campaignId, s);
      repo.db.exec("COMMIT");
      for (const row of repo.db.prepare("SELECT id FROM image_assets").all()) {
        if (!/^[a-f0-9]{64}$/.test(String(row.id)))
          throw Error("Invalid image storage identity.");
        for (const suffix of [".webp", ".thumb.webp"])
          cpSync(
            join(source.images, String(row.id) + suffix),
            join(p.images, String(row.id) + suffix),
            { errorOnExist: true, force: false },
          );
      }
      for (const row of docs) {
        if (!/^[a-f0-9-]{36}\.pdf$/.test(String(row.storage_key)))
          throw Error("Invalid private sourcebook storage key.");
        cpSync(
          join(source.sourcebooks, String(row.storage_key)),
          join(p.sourcebooks, String(row.storage_key)),
          { errorOnExist: true, force: false },
        );
      }
      const grants = JSON.parse(
        existsSync(join(source.root, "player-grants.json"))
          ? readFileSync(join(source.root, "player-grants.json"), "utf8")
          : process.env.RAVENLAND_PLAYER_GRANTS || "[]",
      ).flatMap((g: any) => {
        const own = g.grants
          ?.filter((x: any) => x.campaignId === source.campaignId)
          .map((x: any) => ({ ...x, campaignId: p!.campaignId }));
        return own?.length ? [{ ...g, grants: own }] : [];
      });
      if (grants.length)
        writeFileSync(
          join(p.root, "player-grants.json"),
          JSON.stringify(grants),
          { mode: 0o600, flag: "wx" },
        );
      const report = {
        sourceCommit: "1dad7abd81db14fb0184dd984f97281c1efd1b42",
        sourceCampaign: source.campaignId,
        campaignId: p.campaignId,
        profile: profileFile(p.root),
        checkpoint: !!checkpoint,
        synthetic: true,
        copied:
          "Names, kin, profession, base attributes, skills, talents and matching configured player ownership.",
        reset:
          "Damage, conditions, injuries, companions, dice, plans, chat, Journal, memories, clock.",
        equipment: checkpoint
          ? "Verified checkpoint inventory retained."
          : "Unverified equipment omitted; synthetic Food/Water D8, arrows/torches None, coins default zero, willpower zero.",
        sourceDocuments: docs.length,
        curatedDocuments: curated.length,
        houseRules:
          "Preserved as inactive references in the clean campaign until explicitly approved.",
        images: images.length,
        backup: resolve(backup),
        ownership: grants.length
          ? "Profile-scoped grants copied."
          : "No configured external grants found; trusted local remains available. Configure explicit new-campaign grants before remote player access.",
      };
      writeFileSync(
        join(p.root, "clean-creation.json"),
        JSON.stringify(report, null, 2),
        { mode: 0o600, flag: "wx" },
      );
      return report;
    } finally {
      repo.close();
    }
  } catch (e) {
    if (p) rmSync(p.root, { recursive: true, force: true });
    throw e;
  } finally {
    if (old.db.isTransaction) old.db.exec("ROLLBACK");
    old.close();
  }
}
if (process.argv[1]?.endsWith("phase7-clean.ts"))
  void (async () => {
    loadEnvConfig(process.cwd(), true);
    const a = process.argv.slice(2);
    if (
      a.length !== 7 ||
      a[0] !== "--from" ||
      a[2] !== "--directory" ||
      a[4] !== "--backup" ||
      a[6] !== "--quiesced"
    )
      throw Error(
        "Stop all writers, then use --from <existing-profile> --directory <new-profile> --backup <new-backup> --quiesced.",
      );
    console.log(
      JSON.stringify(await createCleanCampaign(a[1], a[3], a[5]), null, 2),
    );
  })().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });

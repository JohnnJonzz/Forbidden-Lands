import { DatabaseSync } from "node:sqlite";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  realpathSync,
  unlinkSync,
  readdirSync,
  lstatSync,
} from "node:fs";
import { resolve, join, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { readProfile, profileFile, requireProfile } from "../gameplay/profile";
import { SqliteCampaignRepository } from "../sqlite";
import { indexCuratedRule } from "../compendium/indexer";
import { SourcebookLibrary } from "../sourcebooks/library";
import { FileSourcebookStorage } from "../sourcebooks/storage";
import {
  readDatabase,
  closeDatabase,
  libraryRows,
  assetFor,
  hash,
  fileHash,
  has,
  type Row,
} from "./discovery";
const stableId = (s: string) => {
  const h = hash(s).slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`;
};
const pdfMetadata = (r: Row) => ({
  title: r.title,
  category: r.category,
  visibility: r.visibility,
  original_filename: r.original_filename,
});
const ruleIdentity = (r: Row) =>
  hash([
    r.title,
    r.topic,
    r.document_type,
    r.visibility,
    r.body,
    r.source_reference ?? "",
    r.override_scope ?? "",
    r.primary_topic ?? "",
    r.tags ?? "[]",
    r.description ?? "",
  ]);
function libraryFingerprint(d: DatabaseSync) {
  return hash(
    [
      "source_documents",
      "source_chunks",
      "curated_rules",
      "curated_rule_sections",
      "campaign_sourcebooks",
      "campaign_curated_rules",
      "shared_sourcebooks",
    ].map((t) => [
      t,
      has(d, t) ? d.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all() : [],
    ]),
  );
}
export type RecoveryInput = {
  database: string;
  sourcebooks: string;
  sourceCampaign: string;
  directory: string;
  activateHouseRules?: boolean;
};
export type RecoveryPlan = ReturnType<typeof previewRecovery>;
export function previewRecovery(input: RecoveryInput) {
  const p = readProfile(profileFile(resolve(input.directory))),
    sourcePath = realpathSync(input.database);
  if (sourcePath === p.database)
    throw Error("Source and destination must be different databases.");
  const source = readDatabase(sourcePath),
    target = readDatabase(p.database);
  try {
    const rows = libraryRows(source, input.sourceCampaign),
      destination = target
        .prepare("SELECT revision,public_state FROM campaigns WHERE id=?")
        .get(p.campaignId);
    if (
      !source
        .prepare("SELECT 1 FROM campaigns WHERE id=?")
        .get(input.sourceCampaign)
    )
      throw Error("Select a campaign ID from the read-only inventory.");
    const items: Row[] = [];
    for (const [kind, list] of [
      ["pdf", rows.pdfs],
      ["curated", rows.rules],
    ] as const)
      for (const r of list) {
        const sections = has(
          source,
          kind === "pdf" ? "source_chunks" : "curated_rule_sections",
        )
          ? source
              .prepare(
                `SELECT * FROM ${kind === "pdf" ? "source_chunks" : "curated_rule_sections"} WHERE document_id=? ORDER BY sequence`,
              )
              .all(r.id)
          : [];
        const contentHash = kind === "pdf" ? String(r.sha256) : ruleIdentity(r),
          originKey = hash([kind, r.id, contentHash]);
        const existing =
          kind === "pdf"
            ? target
                .prepare(
                  "SELECT * FROM source_documents WHERE sha256=? ORDER BY id LIMIT 1",
                )
                .get(contentHash)
            : target
                .prepare("SELECT * FROM curated_rules")
                .all()
                .find((x) => ruleIdentity(x) === contentHash);
        const idCollision = target
          .prepare(
            `SELECT * FROM ${kind === "pdf" ? "source_documents" : "curated_rules"} WHERE id=?`,
          )
          .get(r.id);
        const destinationId = String(
          existing?.id ??
            (idCollision ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              String(r.id),
            )
              ? stableId(originKey)
              : r.id),
        );
        const linkTable =
            kind === "pdf" ? "campaign_sourcebooks" : "campaign_curated_rules",
          link = has(source, linkTable)
            ? source
                .prepare(
                  `SELECT * FROM ${linkTable} WHERE campaign_id=? AND document_id=?`,
                )
                .get(input.sourceCampaign, r.id)
            : undefined;
        const house =
          kind === "pdf"
            ? r.category === "House Rules"
            : r.document_type === "House Rule";
        const sourceActive =
          kind === "pdf"
            ? link?.applicable !== 0
            : r.campaign_id === input.sourceCampaign
              ? link?.active_override !== 0
              : link?.active_override === 1;
        const accessible = existing
          ? kind === "pdf"
            ? target
                .prepare(
                  "SELECT id FROM accessible_source_documents WHERE campaign_id=? AND id=?",
                )
                .get(p.campaignId, existing.id)
            : target
                .prepare(
                  "SELECT applicable FROM available_curated_rules WHERE campaign_id=? AND id=?",
                )
                .get(p.campaignId, existing.id)
          : null;
        const targetLink =
          existing && has(target, linkTable)
            ? target
                .prepare(
                  `SELECT * FROM ${linkTable} WHERE campaign_id=? AND document_id=?`,
                )
                .get(p.campaignId, existing.id)
            : null;
        const kept = accessible
          ? kind === "pdf"
            ? targetLink?.applicable !== 0
            : accessible.applicable === 1
          : null;
        const applicable =
          kept !== null && !(house && input.activateHouseRules && sourceActive)
            ? kept
            : sourceActive && (!house || input.activateHouseRules === true);
        const asset = kind === "pdf" ? assetFor(r, input.sourcebooks) : null;
        const destinationAsset =
          kind === "pdf" && existing
            ? assetFor(existing, p.sourcebooks, false)
            : null;
        const repairAsset =
          kind === "pdf" && existing && !destinationAsset && asset?.valid;
        const error =
          kind === "pdf"
            ? existing
              ? destinationAsset?.valid || repairAsset
                ? null
                : "Existing destination PDF is missing or corrupt; preserve it and review the recovery source."
              : !asset
                ? "Original PDF missing; saved index remains in the source database."
                : !asset.valid
                  ? "PDF size or SHA-256 differs from its saved metadata."
                  : null
            : null;
        items.push({
          kind,
          sourceId: r.id,
          sourceOwnerCampaignId: r.campaign_id,
          destinationId,
          originKey,
          contentHash,
          action: error
            ? "unrecoverable"
            : repairAsset
              ? "repair-asset"
              : existing
                ? "reuse"
                : "import",
          destinationStorageKey: existing?.storage_key ?? null,
          error,
          sourceMetadata:
            kind === "pdf"
              ? pdfMetadata(r)
              : {
                  title: r.title,
                  topic: r.topic,
                  documentType: r.document_type,
                  visibility: r.visibility,
                  sourceReference: r.source_reference,
                  overrideScope: r.override_scope,
                  primaryTopic: r.primary_topic ?? "",
                  tags: r.tags ?? "[]",
                  description: r.description ?? "",
                },
          metadataConflict:
            kind === "pdf" &&
            existing &&
            hash(pdfMetadata(r)) !== hash(pdfMetadata(existing))
              ? {
                  existing: pdfMetadata(existing),
                  policy:
                    "Existing metadata is retained; original metadata is preserved in this report for explicit review.",
                }
              : null,
          shared:
            kind === "pdf" &&
            has(source, "shared_sourcebooks") &&
            !!source
              .prepare("SELECT 1 FROM shared_sourcebooks WHERE document_id=?")
              .get(r.id),
          associations: has(source, linkTable)
            ? source
                .prepare(`SELECT * FROM ${linkTable} WHERE document_id=?`)
                .all(r.id)
            : [],
          applicable,
          sections: sections.length,
          sectionHash: hash(sections),
          rowHash: hash(r),
          asset: asset ? { ...asset } : null,
          reindex:
            !existing &&
            (sections.length === 0 ||
              (kind === "pdf" && r.status !== "Indexed")),
        });
      }
    const plan = {
      format: "ravenland-library-recovery-v1" as const,
      readOnly: true,
      source: {
        database: sourcePath,
        sourcebooks: resolve(input.sourcebooks),
        campaignId: input.sourceCampaign,
      },
      destination: {
        directory: p.root,
        campaignId: p.campaignId,
        profileId: p.profileId,
        revision: destination!.revision,
        stateHash: hash(destination!.public_state),
        libraryHash: libraryFingerprint(target),
      },
      activateHouseRules: input.activateHouseRules === true,
      items,
      totals: {
        import: items.filter((x) => x.action === "import").length,
        reuse: items.filter((x) => x.action === "reuse").length,
        repairAssets: items.filter((x) => x.action === "repair-asset").length,
        unrecoverable: items.filter((x) => x.action === "unrecoverable").length,
      },
      policy:
        "Only library records/files change. Source is read-only. Imported house rules stay inactive unless explicitly approved in this preview. No campaign snapshot or image is imported.",
    };
    return { ...plan, reviewHash: hash(plan) };
  } finally {
    closeDatabase(source);
    closeDatabase(target);
  }
}
function verifyBackup(directory: string, backup: string) {
  const p = readProfile(profileFile(directory)),
    root = realpathSync(backup),
    manifest = JSON.parse(
      readFileSync(join(root, "backup-manifest.json"), "utf8"),
    );
  if (
    manifest.format !== "ravenland-stopped-campaign-backup" ||
    !manifest.quiesced ||
    realpathSync(manifest.database) !== p.database ||
    !manifest.hashes?.["campaign.sqlite"]
  )
    throw Error(
      "Use a stopped, verified backup of this exact destination profile.",
    );
  // Older Windows backups use native backslashes. Compare portable keys while
  // retaining the original manifest and checking every saved file's bytes.
  const hashes: Record<string, string> = Object.create(null);
  for (const [name, expected] of Object.entries(manifest.hashes)) {
    const key = name.replaceAll("\\", "/");
    if (
      !key ||
      key.split("/").some((part) => !part || part === "." || part === ".." || part.includes(":")) ||
      Object.hasOwn(hashes, key)
    )
      throw Error(`Invalid or duplicate backup asset path: ${JSON.stringify(name)}.`);
    if (typeof expected !== "string" || !/^[a-f0-9]{64}$/.test(expected))
      throw Error(`Invalid backup SHA-256 for ${JSON.stringify(name)}.`);
    hashes[key] = expected;
    const requested = join(root, ...key.split("/"));
    if (!existsSync(requested))
      throw Error(`Backup asset mismatch: ${requested}; expected SHA-256 ${expected}; actual missing.`);
    const f = realpathSync(requested);
    if (
      !f.startsWith(root + sep) ||
      lstatSync(requested).isSymbolicLink() ||
      !lstatSync(f).isFile()
    )
      throw Error(`Unsafe backup asset path: ${requested}; resolved ${f}.`);
    const actual = fileHash(f);
    if (actual !== expected)
      throw Error(`Backup asset mismatch: ${f}; expected SHA-256 ${expected}; actual SHA-256 ${actual}.`);
  }
  for (const [label, path] of Object.entries({
    images: p.images,
    sourcebooks: p.sourcebooks,
    manifest: profileFile(p.root),
  })) {
    const source = manifest.sources?.[label];
    if (
      typeof source !== "string" ||
      !existsSync(source) ||
      realpathSync(source) !== realpathSync(path)
    )
      throw Error(`Backup source path mismatch for ${label}: expected ${path}; actual ${String(source)}.`);
    const current: Record<string, string> = {};
    function walk(f: string, key: string) {
      const stat = lstatSync(f);
      if (stat.isSymbolicLink())
        throw Error(`Current asset symlink is not supported: ${f}.`);
      if (stat.isDirectory())
        for (const n of readdirSync(f)) walk(join(f, n), key + "/" + n);
      else if (stat.isFile()) current[key] = fileHash(f);
      else throw Error(`Unsupported current asset type: ${f}.`);
    }
    walk(path, label);
    const saved = Object.fromEntries(
      Object.entries(hashes).filter(
        ([k]) => k === label || k.startsWith(label + "/"),
      ),
    );
    for (const key of [...new Set([...Object.keys(current), ...Object.keys(saved)])].sort()) {
      if (current[key] !== saved[key]) {
        const assetPath = key === label ? path : join(path, ...key.slice(label.length + 1).split("/"));
        throw Error(`Assets changed since backup: ${assetPath}; backup asset ${join(root, ...key.split("/"))}; expected SHA-256 ${saved[key] ?? "missing (not in backup)"}; actual SHA-256 ${current[key] ?? "missing"}. Import refused; inspect this difference with writers stopped.`);
      }
    }
  }
  const a = readDatabase(p.database),
    b = readDatabase(join(root, "campaign.sqlite"));
  try {
    if (
      hash(a.prepare("SELECT * FROM campaigns ORDER BY id").all()) !==
        hash(b.prepare("SELECT * FROM campaigns ORDER BY id").all()) ||
      libraryFingerprint(a) !== libraryFingerprint(b)
    )
      throw Error(
        "Destination changed since backup. Stop writers and take a fresh backup.",
      );
  } finally {
    closeDatabase(a);
    closeDatabase(b);
  }
}
export async function importRecovery(
  plan: RecoveryPlan,
  confirmation: string,
  backup: string,
) {
  const { reviewHash, ...body } = plan;
  if (confirmation !== reviewHash || hash(body) !== reviewHash)
    throw Error("Review the saved preview and supply its exact reviewHash.");
  const p = readProfile(profileFile(plan.destination.directory));
  if (
    p.profileId !== plan.destination.profileId ||
    p.campaignId !== plan.destination.campaignId
  )
    throw Error("Destination profile changed.");
  const check = readDatabase(p.database);
  try {
    if (has(check, "library_recovery_jobs")) {
      const old = check
        .prepare(
          "SELECT report_json FROM library_recovery_jobs WHERE plan_hash=?",
        )
        .get(reviewHash);
      if (old)
        return { ...JSON.parse(String(old.report_json)), replayed: true };
    }
  } finally {
    closeDatabase(check);
  }
  const current = previewRecovery({
    database: plan.source.database,
    sourcebooks: plan.source.sourcebooks,
    sourceCampaign: plan.source.campaignId,
    directory: p.root,
    activateHouseRules: plan.activateHouseRules,
  });
  if (current.reviewHash !== reviewHash)
    throw Error(
      "Source or destination changed since preview. Generate a fresh preview.",
    );
  verifyBackup(p.root, backup);
  const source = readDatabase(plan.source.database),
    repo = new SqliteCampaignRepository(p.database),
    created: string[] = [],
    jobId = randomUUID();
  let committed = false;
  const report: Row = {
    jobId,
    reviewHash,
    campaignId: p.campaignId,
    source: plan.source.database,
    backup: resolve(backup),
    createdAt: new Date().toISOString(),
    records: [],
    replayed: false,
    sandboxUnchanged: true,
  };
  try {
    requireProfile(repo, profileFile(p.root));
    repo.db.exec("BEGIN IMMEDIATE");
    if (
      hash(
        repo.db
          .prepare("SELECT public_state FROM campaigns WHERE id=?")
          .get(p.campaignId)!.public_state,
      ) !== plan.destination.stateHash ||
      libraryFingerprint(repo.db) !== plan.destination.libraryHash
    )
      throw Error("Destination changed before import.");
    repo.db
      .prepare("INSERT INTO library_recovery_jobs VALUES (?,?,?,?,?)")
      .run(jobId, p.campaignId, reviewHash, "{}", report.createdAt);
    const insert = (table: string, row: Row) => {
      const allowed = new Set(
          repo.db
            .prepare(`PRAGMA table_info(${table})`)
            .all()
            .map((c) => String(c.name)),
        ),
        cols = Object.keys(row).filter((k) => allowed.has(k));
      repo.db
        .prepare(
          `INSERT INTO ${table} (${cols.map((k) => '"' + k + '"').join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
        )
        .run(...cols.map((k) => row[k]));
    };
    for (const item of plan.items) {
      const record: Row = {
        ...item,
        asset: item.asset
          ? { sha256: item.asset.sha256, bytes: item.asset.bytes }
          : null,
        sectionMapping: [],
      };
      report.records.push(record);
      if (item.action === "unrecoverable") continue;
      const table = item.kind === "pdf" ? "source_documents" : "curated_rules",
        sourceRow = source
          .prepare(`SELECT * FROM ${table} WHERE id=?`)
          .get(item.sourceId)!;
      if (hash(sourceRow) !== item.rowHash)
        throw Error("Source metadata changed.");
      if (item.action === "repair-asset") {
        const asset = assetFor(sourceRow, plan.source.sourcebooks),
          key = String(item.destinationStorageKey);
        if (!asset?.valid || !/^[a-f0-9-]{36}\.pdf$/.test(key))
          throw Error("Asset repair failed validation.");
        const target = join(p.sourcebooks, key);
        writeFileSync(target, readFileSync(asset.path), {
          flag: "wx",
          mode: 0o600,
        });
        created.push(target);
        if (fileHash(target) !== sourceRow.sha256)
          throw Error("Repaired asset hash verification failed.");
      }
      if (item.action === "import") {
        const row: Row = {
          ...sourceRow,
          id: item.destinationId,
          campaign_id: p.campaignId,
        };
        if (item.kind === "pdf") {
          const asset = assetFor(sourceRow, plan.source.sourcebooks);
          if (!asset?.valid) throw Error("PDF changed before copying.");
          row.storage_key = item.destinationId + ".pdf";
          const target = join(p.sourcebooks, row.storage_key);
          if (existsSync(target)) {
            if (fileHash(target) !== sourceRow.sha256)
              throw Error(
                "Private destination file conflict; nothing was overwritten.",
              );
          } else {
            writeFileSync(target, readFileSync(asset.path), {
              flag: "wx",
              mode: 0o600,
            });
            created.push(target);
          }
          if (fileHash(target) !== sourceRow.sha256)
            throw Error("Copied PDF verification failed.");
          if (item.reindex) {
            row.status = "Uploaded";
            row.processed_pages = 0;
            row.processing_started_at = null;
          }
        }
        insert(table, row);
        const sectionTable =
            item.kind === "pdf" ? "source_chunks" : "curated_rule_sections",
          sections = has(source, sectionTable)
            ? source
                .prepare(
                  `SELECT * FROM ${sectionTable} WHERE document_id=? ORDER BY sequence`,
                )
                .all(item.sourceId)
            : [];
        if (hash(sections) !== item.sectionHash)
          throw Error("Source index changed.");
        if (!item.reindex || item.kind === "curated")
          for (const section of sections) {
            const collision = repo.db
                .prepare(`SELECT 1 FROM ${sectionTable} WHERE id=?`)
                .get(section.id),
              id =
                collision ||
                !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
                  String(section.id),
                )
                  ? stableId(item.originKey + ":" + section.id)
                  : String(section.id);
            insert(sectionTable, {
              ...section,
              id,
              document_id: item.destinationId,
            });
            record.sectionMapping.push({
              sourceId: section.id,
              destinationId: id,
            });
          }
        if (item.kind === "curated" && !sections.length)
          indexCuratedRule(repo.db, row);
      }
      if (item.kind === "pdf") {
        repo.db
          .prepare(
            "INSERT INTO campaign_sourcebooks VALUES (?,?,?) ON CONFLICT(campaign_id,document_id) DO UPDATE SET applicable=CASE WHEN ? THEN excluded.applicable ELSE applicable END",
          )
          .run(
            p.campaignId,
            item.destinationId,
            Number(item.applicable),
            Number(
              plan.activateHouseRules &&
                sourceRow.category === "House Rules" &&
                !item.metadataConflict,
            ),
          );
        if (item.shared)
          repo.db
            .prepare("INSERT OR IGNORE INTO shared_sourcebooks VALUES (?)")
            .run(item.destinationId);
      } else if (sourceRow.document_type === "House Rule")
        repo.db
          .prepare(
            "INSERT INTO campaign_curated_rules VALUES (?,?,?) ON CONFLICT(campaign_id,document_id) DO UPDATE SET active_override=CASE WHEN ? THEN excluded.active_override ELSE active_override END",
          )
          .run(
            p.campaignId,
            item.destinationId,
            Number(item.applicable),
            Number(plan.activateHouseRules),
          );
      repo.db
        .prepare(
          "INSERT OR IGNORE INTO library_recovery_records VALUES (?,?,?,?,?,?)",
        )
        .run(
          item.originKey,
          item.kind,
          item.sourceId,
          item.destinationId,
          item.contentHash,
          jobId,
        );
    }
    repo.db
      .prepare("UPDATE library_recovery_jobs SET report_json=? WHERE id=?")
      .run(JSON.stringify(report), jobId);
    repo.db.exec("COMMIT");
    committed = true;
    // Only genuinely missing/failed derived indexes are regenerated. Existing sections keep IDs and page references.
    const library = new SourcebookLibrary(
      repo,
      new FileSourcebookStorage(p.sourcebooks),
    );
    for (const item of plan.items.filter(
      (x) => x.kind === "pdf" && x.action === "import" && x.reindex,
    )) {
      try {
        const result = await library.index(p.campaignId, item.destinationId);
        report.records.find(
          (r: Row) => r.originKey === item.originKey,
        ).indexResult = { status: result.status, error: result.error };
      } catch (e) {
        report.records.find(
          (r: Row) => r.originKey === item.originKey,
        ).indexResult = { status: "Failed", error: (e as Error).message };
      }
    }
    repo.db
      .prepare("UPDATE library_recovery_jobs SET report_json=? WHERE id=?")
      .run(JSON.stringify(report), jobId);
    return report;
  } catch (e) {
    if (repo.db.isTransaction) repo.db.exec("ROLLBACK");
    if (!committed) for (const f of created) unlinkSync(f);
    throw e;
  } finally {
    repo.close();
    closeDatabase(source);
  }
}
export function verifyRecovery(directory: string) {
  const p = readProfile(profileFile(resolve(directory))),
    db = readDatabase(p.database);
  try {
    const indexStatus = (table: string, index: string, id: unknown) => {
      const rows = db
        .prepare(`SELECT rowid,text FROM ${table} WHERE document_id=?`)
        .all(id as string);
      const checked = rows.flatMap((r) => {
        const term = String(r.text).match(/[A-Za-z]{4,}/)?.[0];
        return term
          ? [
              !!db
                .prepare(
                  `SELECT 1 FROM ${index} WHERE ${index} MATCH ? AND rowid=?`,
                )
                .get('"' + term + '"', r.rowid),
            ]
          : [];
      });
      return {
        checked: checked.length,
        searchable: checked.filter(Boolean).length,
        missing: checked.filter((x) => !x).length,
      };
    };
    return {
      readOnly: true,
      campaignId: p.campaignId,
      pdfs: db
        .prepare("SELECT * FROM source_documents")
        .all()
        .map((r) => ({
          id: r.id,
          title: r.title,
          visibility: r.visibility,
          status: r.status,
          asset: assetFor(r, p.sourcebooks, false),
          fullTextIndex: indexStatus("source_chunks", "source_search", r.id),
          chunks: db
            .prepare("SELECT COUNT(*) n FROM source_chunks WHERE document_id=?")
            .get(r.id)!.n,
        })),
      curated: db
        .prepare("SELECT id,title,visibility FROM curated_rules")
        .all()
        .map((r) => ({
          ...r,
          fullTextIndex: indexStatus(
            "curated_rule_sections",
            "curated_rule_search",
            r.id,
          ),
          sections: db
            .prepare(
              "SELECT COUNT(*) n FROM curated_rule_sections WHERE document_id=?",
            )
            .get(r.id)!.n,
        })),
      jobs: has(db, "library_recovery_jobs")
        ? db
            .prepare(
              "SELECT id,plan_hash,created_at FROM library_recovery_jobs",
            )
            .all()
        : [],
    };
  } finally {
    closeDatabase(db);
  }
}

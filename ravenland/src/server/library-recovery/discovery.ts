import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  lstatSync,
} from "node:fs";
import { resolve, join, dirname, basename } from "node:path";
export type Row = Record<string, any>;
export const hash = (v: unknown) =>
  createHash("sha256")
    .update(typeof v === "string" ? v : JSON.stringify(v))
    .digest("hex");
export const fileHash = (f: string) =>
  createHash("sha256").update(readFileSync(f)).digest("hex");
export const has = (d: DatabaseSync, t: string) =>
  !!d
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE name=? AND type IN ('table','view')",
    )
    .get(t);
export function readDatabase(file: string) {
  const db = new DatabaseSync(realpathSync(file), { readOnly: true });
  db.exec("PRAGMA query_only=ON;PRAGMA busy_timeout=5000;BEGIN");
  return db;
}
export function closeDatabase(db: DatabaseSync) {
  if (db.isTransaction) db.exec("ROLLBACK");
  db.close();
}
export function sourceCampaigns(db: DatabaseSync) {
  return has(db, "campaigns")
    ? db
        .prepare("SELECT id,public_state FROM campaigns ORDER BY id")
        .all()
        .map((r) => ({
          id: String(r.id),
          name: JSON.parse(String(r.public_state)).campaign?.name ?? "Unnamed",
        }))
    : [];
}
export function libraryRows(db: DatabaseSync, campaign: string) {
  const pdfs = has(db, "source_documents")
    ? db
        .prepare("SELECT * FROM source_documents")
        .all()
        .filter(
          (r) =>
            r.campaign_id === campaign ||
            (has(db, "campaign_sourcebooks") &&
              !!db
                .prepare(
                  "SELECT 1 FROM campaign_sourcebooks WHERE campaign_id=? AND document_id=?",
                )
                .get(campaign, r.id)),
        )
    : [];
  const rules = has(db, "curated_rules")
    ? db
        .prepare("SELECT * FROM curated_rules")
        .all()
        .filter(
          (r) =>
            r.campaign_id === campaign ||
            (has(db, "campaign_curated_rules") &&
              !!db
                .prepare(
                  "SELECT 1 FROM campaign_curated_rules WHERE campaign_id=? AND document_id=?",
                )
                .get(campaign, r.id)),
        )
    : [];
  return { pdfs, rules };
}
export function assetFor(row: Row, folder: string, allowOriginalName = true) {
  const candidates = [
    String(row.storage_key),
    ...(allowOriginalName ? [String(row.original_filename)] : []),
  ].filter((f) => basename(f) === f && !/[\\/]/.test(f));
  let mismatch: {
    path: string;
    bytes: number;
    sha256: string;
    valid: boolean;
  } | null = null;
  for (const name of candidates) {
    const f = join(resolve(folder), name);
    if (
      existsSync(f) &&
      lstatSync(f).isFile() &&
      !lstatSync(f).isSymbolicLink()
    ) {
      const actual = fileHash(f),
        asset = {
          path: realpathSync(f),
          bytes: statSync(f).size,
          sha256: actual,
          valid: actual === row.sha256 && statSync(f).size === row.file_size,
        };
      if (asset.valid) return asset;
      mismatch ??= asset;
    }
  }
  return mismatch;
}
// Bounded, explicit-root discovery. Never evaluates .env files, opens SQLite writable, or follows symlinks.
export function inventory(root: string, maxFiles = 20000) {
  const base = realpathSync(root),
    files: string[] = [],
    errors: Row[] = [];
  let truncated = false;
  function walk(dir: string) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (
        e.isSymbolicLink() ||
        ["node_modules", ".git", ".next"].includes(e.name)
      )
        continue;
      const path = join(dir, e.name);
      if (e.isDirectory()) {
        try {
          walk(path);
        } catch (err) {
          errors.push({ path, error: (err as Error).message });
        }
      } else if (
        e.isFile() &&
        /\.(sqlite|db|pdf|zip)$|(?:profile|backup-manifest)\.json$|^\.env(?:\.local)?$/i.test(
          e.name,
        )
      )
        files.push(path);
    }
  }
  walk(base);
  const databases = files
    .filter((f) => /\.(sqlite|db)$/i.test(f))
    .map((file) => {
      let db: DatabaseSync | undefined;
      try {
        db = readDatabase(file);
        return {
          file,
          campaigns: sourceCampaigns(db),
          pdfs: has(db, "source_documents")
            ? db.prepare("SELECT COUNT(*) n FROM source_documents").get()!.n
            : 0,
          curated: has(db, "curated_rules")
            ? db.prepare("SELECT COUNT(*) n FROM curated_rules").get()!.n
            : 0,
          documents: has(db, "source_documents")
            ? db
                .prepare(
                  "SELECT id,campaign_id,title,category,visibility,status,sha256,storage_key,original_filename FROM source_documents ORDER BY title",
                )
                .all()
            : [],
          customRules: has(db, "curated_rules")
            ? db
                .prepare(
                  "SELECT id,campaign_id,title,topic,document_type,visibility,source_reference,override_scope FROM curated_rules ORDER BY title",
                )
                .all()
            : [],
          sharedDocuments: has(db, "shared_sourcebooks")
            ? db.prepare("SELECT * FROM shared_sourcebooks").all()
            : [],
          documentAssociations: has(db, "campaign_sourcebooks")
            ? db.prepare("SELECT * FROM campaign_sourcebooks").all()
            : [],
          customRuleAssociations: has(db, "campaign_curated_rules")
            ? db.prepare("SELECT * FROM campaign_curated_rules").all()
            : [],
          chunks: has(db, "source_chunks")
            ? db.prepare("SELECT COUNT(*) n FROM source_chunks").get()!.n
            : 0,
          sections: has(db, "curated_rule_sections")
            ? db.prepare("SELECT COUNT(*) n FROM curated_rule_sections").get()!
                .n
            : 0,
        };
      } catch (e) {
        return { file, error: (e as Error).message };
      } finally {
        if (db) closeDatabase(db);
      }
    });
  const pathHints = files
    .filter((f) => /\.env/.test(basename(f)))
    .flatMap((file) =>
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .flatMap((line) => {
          const m =
            /^\s*(RAVENLAND_DB_PATH|RAVENLAND_SOURCEBOOK_DIR)\s*=\s*(.*?)\s*$/.exec(
              line,
            );
          return m
            ? [{ file, key: m[1], path: m[2].replace(/^['"]|['"]$/g, "") }]
            : [];
        }),
    );
  return {
    readOnly: true,
    root: base,
    truncated,
    databases,
    pdfs: files
      .filter((f) => /\.pdf$/i.test(f))
      .map((file) => ({
        file,
        bytes: statSync(file).size,
        sha256: fileHash(file),
      })),
    manifests: files.filter((f) => /(profile|backup-manifest)\.json$/i.test(f)),
    archives: files
      .filter((f) => /\.zip$/i.test(f))
      .map((file) => ({
        file,
        note: "Extract into a new folder before inspecting its databases; do not replace an installation.",
      })),
    pathHints,
    errors,
  };
}

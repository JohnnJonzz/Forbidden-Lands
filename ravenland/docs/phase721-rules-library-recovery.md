# Phase 7.2.1 — Restore the Rules Library and AI retrieval

For Windows “Assets changed since backup” failures immediately after a stopped backup, use the [backup validation hotfix and exact retry instructions](phase721-backup-validation-hotfix.md). Existing Windows backups are supported; do not edit their manifests.

Branch: `feature/phase-7-narrative-gm`. Starting commit: `540d7906a3e8a8092ebee9a390717c767b8f7aee`. The Phase 6 archive remains `41a274aeb15e66aeb86c7eff3f4a8322084fa15d`.

## What Git history establishes

The original library is recoverable as code and has been reused, not rebuilt:

| Historical commit | Capability |
| --- | --- |
| `164c2a1` | Private PDF upload/storage, extraction, indexed passages, Public Rules retrieval |
| `a05d41f` | Structured Rules Compendium and player Rules Library |
| `4e193f2` | Heading-aware indexing/interpretation and persistent application dialogs |
| `a32a987` | One result per document, reviewed searchable metadata, topics, tags and descriptions |
| `41a274a` | Preserved Phase 6 baseline, including those services and library inheritance |

Comparing baseline `41a274a` with Phase 7.2 commit `540d790`, the player `RulesLibrary`, curated `RulesCompendium`, compendium service and original retrieval service are unchanged. `SourcebookLibraryPanel` differs by 14 lines, mainly upload/authentication improvements. Private files and databases are excluded from Git; restoring this code cannot recreate uploaded content that is absent from the machine.

The Phase 6 **Rules Library** tab opened the familiar searchable browser. Administration was in Campaign Settings, with PDF uploads and the curated editor. Phase 7.2 instead opened the administrator PDF panel under the Rules Library tab. The curated editor still existed inside it; it was not deleted. Ordinary players did not receive the familiar browser in the older Phase 7 screen. The shared AI GM used a four-hit PDF search and bypassed the richer curated/house-rule planner. The clean-profile creator copied PDFs but omitted curated library records.

Additional confirmed issues: the upload proxy demanded a separate global review token even when the route authorized the assigned Table GM; the curated text-import request omitted its required campaign ID. The generic recovery search also missed the Handbook's specific Cold warmth/recovery paragraph for the requested acceptance question.

## Restored application behavior

The Phase 7 Rules Library now reuses `RulesLibrary` as its default browser for authenticated campaign players. An authorized Table GM gets **Manage documents and custom rules**, reusing the original PDF panel and Rules Compendium. This retains document browsing, title/topic/source filters, passage readers, surrounding context, metadata editing, Markdown/text import, uploads, indexing status, reindexing and guarded deletion. There is no extra unlock prompt for an already authorized Table GM. Unsaved curated edits retain the existing discard guard.

PDF uploads still use bounded 64 MiB file validation and the existing 65 MiB Next proxy allowance; the proxy and route now agree on actual Table GM authorization. Text imports include their campaign ID. Sourcebook/compendium mutations remain server-protected. Phase 7 player browsing checks campaign access; private GM documents cannot be fetched through the player rules endpoint or administered by an ordinary player.

The clean-profile creator now retains curated bodies, metadata and sections too. It carries them as library references; imported House Rules are inactive in a fresh campaign until explicitly approved. This does not copy old memories, Journal entries, conversations or gameplay state.

## AI integration

Ordinary rules questions now use the existing bounded `retrieveRules` planner, not a new procedural engine. The model receives relevant selected passages, supplied citation identities, physical PDF pages or curated section/source references, applicability and coverage limits. Relevant approved scoped House Rules are presented first, then original PDF evidence, then interpretation aids; the system prompt requires the distinction and prohibits invented citations. Explicit original-Handbook questions use the original-PDF-only path. The source-name parser now recognizes “What does the original … Handbook say …”.

Cold recovery queries now specifically retain the actual Cold/warmth/recovery passage on **physical PDF page 116**. These are retrieval vocabulary/evidence checks, not executable Cold rules, character updates or Quarter-Day gates. The supplied passages determine the answer. An administrator attribution is not treated as a verified printed-page number.

Only selected passages are sent, within the original 3,000-token default retrieval budget, not entire PDFs. Rules-question evidence uses the party-authorized Public Rules/Player Visible library. GM-only materials remain available to authorized administrators in the management panel and are excluded from this shared rules-answer packet. General scene-source lookup retains its existing authorization behavior. Safe per-turn evidence stores citation metadata rather than full source passages. Unsupported areas must be acknowledged; general model knowledge is provisional when indexed evidence is missing.

## Actual private data findings

Read-only discovery inspected the available cloud profiles/backups and repository data paths:

| Location | PDF records | Indexed chunks | Curated records |
| --- | ---: | ---: | ---: |
| `/workspace/phase7-development` | 0 | 0 | 0 |
| Available `phase7-development-backup-7a` and `phase7-development-backup-before-7b` | 0 | 0 | 0 |
| Available `phase7-backup-before-7.2` and clean-creation backups | 0 | 0 | 0 |
| `/workspace/phase72-clean` | 2 | 616 | 0 |

The sandbox already contains the fifth-printing Player's Handbook (212 pages, Public Rules, 243 chunks) and GM Guide (268 pages, GM Only, 373 chunks), uploaded/indexed during Phase 7.2. Both file hashes match their saved metadata; read-only FTS checks find all 616 indexed chunks. These are **existing Phase 7.2 documents**, not newly recovered legacy uploads.

**No unavailable original user library has been restored in the cloud.** No legacy Phase 6 database containing the supplemental/custom library was found here. The original supplemental titles, IDs, bodies and files therefore cannot honestly be enumerated or claimed recovered. They may still exist in the user's Windows installation or backups. No artificial test database is counted as recovered user content. No legacy import was automatically applied to the cloud sandbox; its campaign state, images and libraries remain untouched by recovery operations.

The normal legacy locations are `ravenland/data/ravenland.sqlite` and its sibling `sourcebooks` directory. `RAVENLAND_DB_PATH` and `RAVENLAND_SOURCEBOOK_DIR` can override them. Indexed PDF metadata/passages live in `source_documents`/`source_chunks`; curated documents/sections/metadata live in `curated_rules`/`curated_rule_sections`; SQLite FTS tables and inheritance links provide search and associations. Phase 7 profiles name private paths in `phase7-profile.json`. Stopped backups contain `campaign.sqlite`, `sourcebooks`, image assets, the profile manifest and `backup-manifest.json`. Uploaded PDFs use UUID storage names, so original-looking filenames alone are not a complete inventory.

## Recovery tools and safety

`npm run library:recovery -- ...` provides four separate local administrator operations:

- `inventory --root <folder>`: read-only, bounded folder discovery; SQLite campaign IDs, document/custom-rule metadata, index counts, PDF hashes, profile/backup manifests, ZIP locations and **only non-secret path hints** from environment files. It excludes dependency/build/Git folders and symlinks. It does not execute environment files or reveal API keys, campaign conversations or source bodies. A truncated inventory is explicitly labeled. ZIPs are reported; extract a backup into a new folder before inspecting its database.
- `preview --database <legacy.sqlite> --sourcebooks <legacy-assets> --source-campaign <id> --directory <sandbox>`: opens both databases read-only and produces a saved plan with source/destination fingerprints, per-document actions, hashes, missing/corrupt files, metadata conflicts, applicability and stable ID mappings. It changes nothing. Add `--activate-house-rules` only when the Table GM explicitly approves transferring applicable source house rules into this campaign. Without it, new House Rules remain reference-only.
- `import --plan <preview.json> --confirm <reviewHash> --backup <stopped-backup> --quiesced`: validates the exact reviewed plan, source/target drift, backup format/hashes, matching profile, campaign/library state and backed-up assets. Only library rows and private PDF files change. Source stays read-only. Campaign snapshots, revisions, memories, Journal, dice, map, images, clock and conversation are not replaced. Repeating the same plan returns its committed receipt rather than importing again.
- `verify --directory <sandbox>`: read-only file hash/size checks, statuses, counts and actual per-section FTS lookup checks, plus import receipts. `checked/searchable/missing` distinguishes tested search entries from row counts alone.

All commands support `--output <new-report.json>` to write UTF-8 JSON directly, avoiding PowerShell encoding/redirect problems. Existing report files are never overwritten. Reports contain private metadata/paths and should stay outside public assets/GitHub.

The importer preserves canonical IDs when possible and records deterministic mappings for ID collisions. Identical existing PDFs reuse their canonical record; metadata differences are explicitly retained in the report for review, not silently overwritten. Curated identity includes body and classification/scope metadata. Shared PDF flags are preserved, with one canonical record per destination database and explicit campaign references rather than duplicate indexes per campaign. Original owner IDs and source association lists remain in the report; unrelated legacy campaign state is not imported. Separate profiles retain independent private file copies.

Complete PDF chunks and curated sections keep IDs, headings and page/section references; target insert triggers populate the corresponding local FTS row IDs. Only missing/failed derived indexes are regenerated from retained PDF bytes or curated bodies. Missing canonical PDF bytes can be repaired from a hash-verified legacy copy without duplicating the document/index. A corrupt existing destination file is reported for preservation/review rather than overwritten. Source records whose physical originals are missing/corrupt are explicitly marked unrecoverable; their saved source indexes remain untouched. Recoverable documents can still be imported, and every skipped item appears in the report. This is not permission to claim skipped originals restored.

Migration `029_library_recovery.sql` adds import provenance/receipts and permits explicit own-campaign links to keep recovered House Rules inactive. Existing owned rules without those links retain their prior applicability. It updates derived views; it does not rewrite campaign snapshots. Preview/inventory/verification do not run migrations. Import applies required schema only after backup validation. Starting the updated app also applies the normal additive schema, but performs no legacy import.

If a transaction fails, its inserted records and receipt roll back, and only newly copied PDF files are removed. After a committed import, a failed PDF reindex is reported and retained for ordinary reindex/recovery; it is not disguised as success. Reports are also saved in the destination database, so a lost console/file response can be recovered by replaying the same plan. Full rollback uses the verified stopped backup, restoring database/profile/assets together; never overwrite the new database with a Phase 6 database.

## Windows ZIP instructions

Keep the existing old installation and current sandbox directories. Stop **all** servers writing either source or destination. Download/extract this branch's ZIP into a new code folder, use Node.js 24+, and open PowerShell in its `ravenland` subfolder. Privately retain/copy the existing `.env.local`; do not paste credentials or publish the recovery reports. No Git command is required.

Set actual paths (do not use Ravenland Mysteries as the destination):

```powershell
npm ci
$LegacyDirectory = 'C:\Ravenland\old-installation\ravenland'
$SandboxDirectory = 'C:\Ravenland\phase72-clean'
$RecoveryDirectory = 'C:\Ravenland\recovery-721-new'
New-Item -ItemType Directory -Path $RecoveryDirectory
```

**1. Inventory.** Run this once for each old installation or extracted backup folder, using a new report filename each time:

```powershell
npm run library:recovery -- inventory --root $LegacyDirectory --output "$RecoveryDirectory\inventory.json"
$Inventory = Get-Content -Raw "$RecoveryDirectory\inventory.json" | ConvertFrom-Json
$Inventory.databases | Select-Object file,pdfs,curated,chunks,sections
$Inventory.databases.campaigns | Format-Table id,name
$Inventory.databases.documents | Format-Table id,campaign_id,title
$Inventory.databases.customRules | Format-Table id,campaign_id,title
```

For a ZIP backup, use Windows Extract All or `Expand-Archive` into a **new** directory, then inventory that extracted folder. Never extract over the old installation or sandbox. Consult inventory path hints/profile/backup manifests if files live outside the application folder.

**2. Preview.** Use the database, sourcebook directory and source campaign ID found above. In a stopped-backup folder these are often `<backup>\campaign.sqlite` and `<backup>\sourcebooks`.

```powershell
$LegacyDatabase = "$LegacyDirectory\data\ravenland.sqlite"
$LegacySourcebooks = "$LegacyDirectory\data\sourcebooks"
$LegacyCampaignId = 'paste-the-source-campaign-UUID-from-inventory'
npm run library:recovery -- preview --database $LegacyDatabase --sourcebooks $LegacySourcebooks --source-campaign $LegacyCampaignId --directory $SandboxDirectory --output "$RecoveryDirectory\preview.json"
$Plan = Get-Content -Raw "$RecoveryDirectory\preview.json" | ConvertFrom-Json
$Plan.totals
$Plan.items | Select-Object kind,sourceId,destinationId,action,applicable,error
```

Review `sourceMetadata`, metadata conflicts, missing files and shared associations in the JSON. If the library has several owning campaigns, repeat preview/import for the additional intended owners, with a new report and fresh sandbox backup each time. Existing canonical documents are reused; unrelated campaign data is never imported. Globally shared records without a selected-campaign link can be recovered by selecting their owning campaign from inventory. If you explicitly want the source campaign's applicable House Rules active here, make a **new preview filename** with `--activate-house-rules`, review it, and load that plan instead. The flag is an approval choice, not required for restoring/browsing custom content.

**3. Back up the sandbox.** Keep writers stopped. The backup destination must be new, outside profile/assets, with an existing parent directory:

```powershell
$BackupDirectory = "C:\Ravenland\sandbox-before-library-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
npm run phase7:backup -- --directory $SandboxDirectory --output $BackupDirectory --quiesced
```

**4. Import the reviewed plan.** No PDF re-upload or destructive database copying is involved:

```powershell
npm run library:recovery -- import --plan "$RecoveryDirectory\preview.json" --confirm $Plan.reviewHash --backup $BackupDirectory --quiesced --output "$RecoveryDirectory\import-report.json"
```

Use the same preview filename that produced `$Plan`. If anything changed since preview/backup, the command refuses; keep writers stopped and create fresh reports/backups. Check all unrecoverable items and index failures. A repeat of the same successful plan returns its receipt; use a new output filename for that receipt.

**5. Verify and start.**

```powershell
npm run library:recovery -- verify --directory $SandboxDirectory --output "$RecoveryDirectory\verification.json"
npm run dev:phase7 -- --directory $SandboxDirectory
```

Hard-refresh the printed campaign play URL. Open **Rules Library** to browse/search public rules and custom references. An authorized Table GM can open **Manage documents and custom rules** for private sources, metadata, indexing and uploads. Ask the exact Handbook Cold question and a relevant approved custom-rule question. Verify citations and classifications. The provider still requires valid server-side development credentials; the non-network `phase7:ai-status` command can inspect configuration without a paid request.

For rollback, stop writers, preserve the post-import profile separately, verify `backup-manifest.json`, then restore the backed-up database, manifest, image and sourcebook trees **together at their original paths**, replacing whole asset trees rather than merging. Do not leave newer WAL/SHM files beside the restored database. A code ZIP is not a data backup. Keep the legacy installation unchanged throughout.

## Validation and remaining acceptance

Eleven focused tests cover read-only discovery/preview, genuine fifth-printing PDF import and citations, synthetic custom rules, metadata/ID preservation, canonical sharing, once-only replay, explicit applicability, source/target drift and corrupt assets, actual npm entrypoints, deterministic ID collisions, missing-index rebuild, transactional rollback, missing-file repair, and future clean-profile retention. “Genuine PDF” means the original supplied book was actually indexed; it does **not** mean a live AI response was generated.

The dedicated controlled browser test passed: restored document/section reading; original Handbook evidence; synthetic approved custom-rule classification; assigned Table GM PDF upload/indexing with no global review token/unlock; Markdown import/save; player and unauthenticated access restrictions; restart persistence; mobile rendering; unchanged Sandbox mechanics. Two SDK calls were intercepted by a controlled fixture. Screenshots under [phase721-screenshots](phase721-screenshots) show metadata/synthetic test material, not private source-body snapshots.

Validation passed: **185/185 Phase 7 tests**, **608 general checks and 289 real-PDF checks**, all eleven focused recovery tests (including nonempty Sandbox preservation), the dedicated two-call controlled library browser, retained shared-play browser, large-file upload browser, simplified AI GM browser, typecheck and production build. The upload browser verified the complete 15,872,068-byte Handbook, 64 MiB rejection, interrupted/malformed uploads, indexing and restart. **Live-provider answer acceptance remains unverified:** no authorized development API credentials/paid-call authorization are available in this cloud task, and no paid calls were made. Controlled provider output does not establish real model judgment. Likewise, restored code and fixture imports do not establish recovery of the absent original Windows library. The supplied Windows tools are the explicit non-destructive path to that remaining private data.

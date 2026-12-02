# Phase 7.2.1 backup validation hotfix

## Confirmed cause

The backup writer used the operating system's native separator in `backup-manifest.json` hash keys. Windows produced entries such as `images\scene.webp` and `sourcebooks\<UUID>.pdf`. The import verifier generated current keys with `/` and selected saved entries using `label + "/"`. On Windows, file/hash verification succeeded, but the subsequent saved-assets selection was empty. An unchanged current asset tree was then compared with an empty saved tree, producing the misleading “Assets changed since backup” error. A fresh backup repeated precisely the same error.

The backup and sandbox roots were correct. No timestamps participate in this comparison. It scans only the configured images, sourcebooks and profile manifest, not the surrounding installation or sibling backup directory. A new file actually placed inside a configured asset tree is deliberately detected and refused. The supplied Windows backup/manifest was not available in this cloud environment, so no particular original filename/hash from that machine can be reported. The separator defect is confirmed in code and reproduced with a real stopped backup using the exact Windows manifest-key encoding on an equivalent Linux filesystem; this is not a claim of a native Windows execution.

## Correction and safeguards

- New backups write portable `/` hash keys.
- Import accepts old Windows `\` keys and portable `/` keys, resolves them beneath the actual backup root, and compares identical canonical relative keys.
- Absolute/drive paths, traversal, empty path segments and ambiguous duplicate normalized keys are rejected. Root containment, symlink restrictions, SHA-256 checks, profile identity, database/library comparison, reviewed-preview hash and stopped-backup requirements remain enforced.
- Manifest source paths are compared by canonical filesystem identity rather than raw spelling. No database or library records change before validation succeeds.
- A mismatch identifies the current asset path, backup asset path and expected/actual SHA-256 (or missing state). A corrupt/missing backup file similarly names its path and expected/actual values. Unsupported paths/types are identified explicitly.
- No backup-manifest editing, campaign reset or integrity bypass is needed. An existing stopped backup and recovery preview remain usable if their contents and the sandbox still match. Genuine changes continue to refuse import.

## Windows ZIP update and retry

1. Stop every application process writing this sandbox or the legacy source. Preserve the existing sandbox, legacy installation, recovery preview and `Ravenland-Library-Backup-721-02` untouched.
2. Download the fixed commit's ZIP linked in the completion message and use **Extract All** into a new code folder. Do not extract over your sandbox or old installation. Use Node.js 24 or newer. Open PowerShell in the new code folder's `ravenland` subfolder; privately copy the required `.env.local` if applicable.
3. Run the following, setting `$PlanFile` to the **existing preview JSON** created by `library:recovery preview`. Do not use an inventory or import report in its place.

```powershell
npm ci
$SandboxDirectory = 'C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox'
$BackupDirectory = 'C:\Users\creba\Documents\Test 2\Ravenland-Library-Backup-721-02'
$PlanFile = 'C:\Users\creba\Documents\Test 2\YOUR-EXISTING-RECOVERY-PREVIEW.json'
$Plan = Get-Content -Raw $PlanFile | ConvertFrom-Json
$Plan.totals
$ReportDirectory = "C:\Users\creba\Documents\Test 2\Library-Recovery-Fixed-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
New-Item -ItemType Directory -Path $ReportDirectory
npm run library:recovery -- import --plan $PlanFile --confirm $Plan.reviewHash --backup $BackupDirectory --quiesced --output "$ReportDirectory\import.json"
```

Check that the import command succeeded before continuing. There is no requirement to take yet another backup merely to fix this separator error. If it refuses, retain the precise new diagnostic; inspect the named difference. Never edit the manifest to hide it. Source/target changes since preview or actual changes since backup require a newly reviewed preview and stopped backup after that change is understood.

4. Verify the result before starting the server:

```powershell
npm run library:recovery -- verify --directory $SandboxDirectory --output "$ReportDirectory\verify.json"
$Verification = Get-Content -Raw "$ReportDirectory\verify.json" | ConvertFrom-Json
$Verification.pdfs | Select-Object title,status,chunks,asset,fullTextIndex
$Verification.curated | Select-Object title,sections,fullTextIndex
$Verification.pdfs.Count
$Verification.curated.Count
```

For the reported plan, expect three valid indexed PDFs, 26 curated documents, and zero missing full-text index entries. Inspect the import report for failures. Source documents retain their established visibility; imported house rules retain the original preview's activation choice.

5. A repeat of that same successful import safely returns its receipt rather than creating duplicates. Use a fresh output filename:

```powershell
npm run library:recovery -- import --plan $PlanFile --confirm $Plan.reviewHash --backup $BackupDirectory --quiesced --output "$ReportDirectory\replay.json"
npm run dev:phase7 -- --directory $SandboxDirectory
```

Open the printed existing sandbox URL and hard-refresh. Browse/search **Rules Library**, open a PDF and a curated rule, and check your sheets, conversation, Journal, date, map and images. No new campaign is created. The existing full recovery guide documents rollback using the verified complete stopped backup if needed.

## Regression evidence

The unchanged-backup regression checks old Windows backslash keys, nested image filenames with spaces, timestamp-only differences, and portable keys from new backups. The full-count case imports 28 records/reuses one and verifies three indexed PDFs, 26 searchable curated documents, nonempty saved conversation/Journal and unchanged campaign snapshot/images. Its content is one genuine supplied fifth-printing Handbook plus two explicitly synthetic PDF fixtures and synthetic curated entries; it is not the user's unavailable three-book/26-document library. Repeat import returns its receipt and a fresh preview has no imports.

Negative cases modify, remove and add current image assets, corrupt a backed-up image, inject unsafe paths and introduce duplicate normalized manifest keys. Every case refuses before importing, with exact values where relevant. Existing recovery regressions retain source/destination drift, PDF hash corruption, canonical reuse, rollback, metadata/IDs, real Handbook passages and visibility checks. No live campaign data or paid provider call is used.

Validation passed: **187/187 Phase 7 regression tests**, **13/13 focused library-recovery tests**, the final full-count actual npm backup/import acceptance case with protected campaign/map/image/memory tables compared, and TypeScript typecheck. The PDF parser, retrieval planner, provider and UI were unchanged; this hotfix uses the genuine Handbook within the recovery tests rather than claiming another full 289-case original-PDF run or live-provider acceptance. The unchanged-backup test failed against the old verifier before the correction and passed afterward. Native Windows execution and import of the user's actual private library remain to be confirmed using the instructions above.

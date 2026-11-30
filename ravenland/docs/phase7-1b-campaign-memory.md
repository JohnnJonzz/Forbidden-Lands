# Phase 7.1B — Campaign memory and fixed Conversation header

Branch: `feature/phase-7-narrative-gm`. This report ships with the implementation commit; use the commit linked by the completion message for the exact revision. No Phase 7.1C/D work, live campaign migration, campaign reset, or paid model request was performed.

## Existing systems retained

Canon uses `SqliteMemoryRepository` / `campaign_memories`, including proposals, provenance, revision checks, locks and history. The Journal remains `Session.journal`, in the existing Journal navigation. The shared conversation queue, polling, OpenAI SDK provider, sourcebook indexing, authoritative clock, sheets, resource dice, Push, inventory, map, weather and Quarter-Day completion remain the existing implementations.

## Data and explicit adoption

Migration `007_campaign_knowledge` adds adoption settings, per-turn capture receipts, a compact current-situation snapshot, idempotent GM command receipts and before/after Journal/situation audit records. It does not create a second canon or Journal. Optional `knowledgeKind` and Journal metadata preserve legacy records without rewriting them. Legacy canon remains visibly unclassified until deliberately reviewed; historical messages are not replayed into new memories.

`phase7:campaign-knowledge` requires an existing shared-GM profile and a hash-verified stopped backup of that exact profile. It reuses the prior adoption checks and installs its metadata transactionally and idempotently. Session contents are unchanged by adoption. An interrupted transaction rolls back; rerunning the command is safe. Older, unadopted profiles retain their previous behavior. The fixed Conversation presentation applies to the existing shared-GM interface.

The current isolated profile and Ravenland Mysteries were neither reset nor migrated. Migration was tested only on disposable fixtures. The older synthetic test-run reset adapter deliberately fails closed on migration 007; do not reset an adopted B profile through that older adapter. Full backup restoration remains the rollback procedure.

## Capture, provenance and review

One existing narrative request may return optional `knowledge` metadata alongside the reply. There is no second summarization call. Metadata allows up to three significant memory proposals, one concise Journal account, and a current-situation summary. Exact evidence must occur in the current saved player or GM message; characters must exist. Recall instructions explicitly prohibit recapturing old history as new events. The fox scenario updates immediate context without permanent canon or a Journal entry.

AI canon always starts as a proposal. Information is classified as fact, claim, belief, rumor, theory or secret. A claim/suspicion cannot silently become approved fact. The prompt distinguishes these classes, and automatic summaries containing claim/belief language are conservatively downgraded. The Table GM can approve, reject, correct, lock, archive and restore through the existing Journal tab, with a reason and optimistic revision check. Restoring rejected proposals returns them to review rather than silently approving them.

Significant player-known Journal accounts appear without interrupting play, visibly marked AI-generated and unreviewed. They include the actual saved date, quarter, location, participants, relevant NPCs, discoveries, decisions/objectives and conversation links. Manual GM additions, edits, visibility changes, archive and before-image restoration are audited. Legacy unknown dates stay unknown. Routine mechanical completion records are retained but collapsed in the Journal; repetitive pending-dice messages are hidden from the story display while saved messages and expandable dice history remain intact.

Capture runs within the existing saved-response transaction, with its own savepoint. Duplicate turns and retrying GM commands reuse receipts. Optional metadata failure rolls back the metadata, preserves the successful narration and shows a quiet GM diagnostic. It does not replay a paid request or pretend that a failed capture succeeded.

## Retrieval and narrative context

Retrieval is deterministic and read-only: up to six relevant canon records, six selected Journal accounts, four relevant provisional proposals and four relevant rejections. Journal-linked canon is fetched directly, allowing old encounters to remain retrievable behind many unrelated memories. Corrected current canon wins over historical text. Rejections appear as explicit negative evidence; pending corrections cannot supersede approved facts. Legacy Journal history remains available.

For adopted profiles, recent conversation is bounded to 16 messages of up to 1,200 characters each. Existing character/state/source excerpts remain bounded; the provider retains its overall 96 KiB context guard. The current narrative summary survives restart but is invalidated when its saved clock, location, weather or calendar labels no longer match. Authoritative current fields and character conditions are always read from the campaign, never accepted from model prose.

The working A.1 narrative instructions remain intact. B adds significance/evidence guidance, classification, corrected-canon precedence, no needless dice for harmless details, no invented resolution, varied prose and no mandatory menu after every response. Mechanical state mutations remain outside narrative metadata.

## Privacy

The authenticated knowledge API requires campaign membership and character access; only the actual assigned Table GM can review/edit or see private records and audit history. Player views, shared model context, presentation and campaign exports filter secret/archived Journal records and hidden memory references. Shared model context conservatively excludes GM-only canon even when a GM sends the shared message. Existing private backstory/injury restrictions remain in force.

The legacy unauthenticated AI context/memory/recap GET endpoints fail closed for B profiles and direct callers to the authenticated API. Anonymous B campaign export is rejected. This does not turn participant credentials into Table GM authority. Do not put secrets into public conversation text: already-published messages remain shared history.

## Verification and limits

All provider results below are **controlled fixtures**, including the actual SDK transport browser interception. They are not live OpenAI judgment. No provisioned development API key or paid authorization was used in this cloud task. The user reports A.1 live narration is working; that report is distinct from these cloud results.

The browser merchant/fox/recall scenario uses exactly **three model calls**, one per player exchange; scrolling, Journal reading, GM reviews, reconnection and tab switches add **zero**. Context sizes and provider/fallback/metadata status are recorded without logging private payloads. A separate integration scenario drives 32 unrelated intervening exchanges, closes/reopens SQLite and retrieves the old encounter; those injected calls are not counted as browser SDK calls.

Automated coverage includes explicit adoption/unchanged Session, restart, exact provenance, unsupported evidence, transaction rollback, injected migration interruption and retry, failed optional capture, same-ID retry, correction CAS, audit/restoration, secret filtering, old linked memories behind 110 unrelated records and two simultaneous messages sharing the existing ordered lane. The browser uses three separate authenticated players, actual GM assignment, public API/export checks and a server restart. It verifies the merchant claim, Rose's belief, clue and unresolved outcome without secret disclosure; no authoritative mechanics change.

The fixed region includes brand/campaign, navigation, Current Scene and the named divider. Only the adventure pane scrolls, with the composer below it. Desktop 1440×900, tablet 900×900 and mobile 390×844 are checked by measured bounding boxes, wheel and keyboard scrolling. Touch scrolling and a 390×400 short-screen fallback are also exercised. Trackpad gestures are represented by browser wheel events, not a physical trackpad. Mobile tests use Chromium emulation, not physical iOS Safari or a real soft keyboard.

Screenshots: [desktop before](phase7-1b-screenshots/desktop-before.png), [desktop after](phase7-1b-screenshots/desktop-after.png), [tablet before](phase7-1b-screenshots/tablet-before.png), [tablet after](phase7-1b-screenshots/tablet-after.png), [mobile before](phase7-1b-screenshots/mobile-before.png), [mobile after](phase7-1b-screenshots/mobile-after.png). “Before/after” means before and after scrolling the same new layout.

Validation results:

| Check | Result |
| --- | --- |
| Phase 7 regression suite | 136 passed; the subsequently expanded B suite also passed all 13 focused cases |
| General/Phase 6 regression suite | 608 passed |
| Original private fifth-printing PDF integration | 289 passed, using the actual private PDFs |
| B memory/multiplayer/layout browser | Passed; 3 controlled SDK calls, 0 paid calls |
| Existing A.1 narration browser | Passed; 2 controlled SDK calls, verbatim replies, refresh/restart, visible missing-key error |
| Existing C.2 shared-play desktop/mobile browser | Passed; 4 controlled SDK calls, sheet dice/Gear/Push, 8 resource dice, batch-once, Night→Morning, Rules Library, scene image and restart |
| Typecheck | Passed |
| Production build | Passed, Next.js 16.4.3 optimized production build |

The 136-test run included the initial 11 B cases. Two additional B cases then passed in the final 13-case focused run: stale-scene invalidation and injected migration interruption/clean retry. These counts overlap and should not be added together.

Long-term retrieval is bounded keyword/provenance retrieval, not exhaustive semantic search. Significance and narrative quality still depend on the configured model; exact evidence is provenance, not proof of truth. The quiet GM review remains necessary for canonical approval. Capture warnings permit manual repair through Journal/canon controls, without silently retrying historical model output.

## Windows update from a ZIP

Use Node **24 or later**. Keep the old application folder, original profile and backup. These instructions reuse the same campaign and indexed books; do not run setup or create another campaign.

1. Stop the current Ravenland server with **Ctrl+C**, and close any other process writing to its profile.
2. In GitHub, open the completion message's pinned ZIP link while signed in. Download and extract it into a **new folder**, for example `C:\Games\Forbidden-Lands-71B`. The ZIP may contain an additional top-level `Forbidden-Lands-<commit>` directory; locate its `ravenland` folder.
3. Copy your old `ravenland\.env.local` privately into the new `ravenland` folder. Preserve existing development credentials and player grants. Never paste keys into chat or commit them. Existing process environment variables override this file.
4. Open PowerShell in the **new `ravenland` folder**. Set `$Profile` to the absolute path of your **existing Phase 7 profile directory**, containing `phase7-profile.json`. If it lives inside the old application folder, retain that folder. Replace the example below with your real path.

```powershell
$Profile = 'C:\Games\existing-phase7-development'
$Backup = "$Profile-backup-before-71b-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
node --version
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed; stop here.' }
npm run phase7:backup -- --directory $Profile --output $Backup --quiesced
if ($LASTEXITCODE -ne 0) { throw 'Backup failed; stop here.' }
npm run phase7:shared-play -- --directory $Profile --backup $Backup
if ($LASTEXITCODE -ne 0) { throw 'Shared-play adoption failed; stop here.' }
npm run phase7:gm-foundation -- --directory $Profile --backup $Backup
if ($LASTEXITCODE -ne 0) { throw 'GM adoption failed; stop here.' }
npm run phase7:campaign-knowledge -- --directory $Profile --backup $Backup
if ($LASTEXITCODE -ne 0) { throw 'Memory adoption failed; stop here.' }
npm run phase7:ai-status
npm run dev:phase7 -- --directory $Profile --port 3000
```

The prerequisite adoptions are idempotent for an already upgraded profile. The new command reports milestone `7.1B`, `sessionReplaced:false`, `clockAdvanced:false`, `historicalRollsReplayed:false`. If the campaign changed since backup, stop and take a new stopped backup rather than bypassing verification.

5. Open `http://localhost:3000`, select the existing campaign and hard-refresh all player browsers (**Ctrl+F5**). Use the existing player/GM authentication setup. Confirm sheets, dice, map, books, images, clock and old Journal are still present. The Journal tab contains quiet proposals and GM controls only for the assigned GM.
6. `phase7:ai-status` is a non-network configuration check, not a paid acceptance test. Preserve the working `OPENAI_API_KEY`, `OPENAI_MODEL` and `RAVENLAND_AI_MODE` settings from A.1. A real scene request uses your configured paid provider as usual. This update does not require reuploading sourcebooks or copying files into the database.

### Rollback

Stop the new server. Keep the failed/new profile separately for diagnosis. Restore the **whole stopped backup** (database, associated asset trees and profile configuration) using `backup-manifest.json` to identify the original absolute destinations. Do not merge database files or leave newer SQLite `-wal`/`-shm` files alongside a restored database. Restore to the original paths because the profile contains absolute paths. Then launch the retained old application against the restored profile. A code-only ZIP rollback does not revert campaign data; restoring the pre-upgrade backup discards changes made after it. Keep both copies until verified.

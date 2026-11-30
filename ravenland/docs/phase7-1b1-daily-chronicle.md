# Phase 7.1B.1 — Daily Chronicle

Branch: `feature/phase-7-narrative-gm`. This document ships in the implementation commit linked by the completion message. No live campaign was migrated or reset, and no paid API calls were made.

## Experience and reused systems

The assigned Table GM can open **Review Today's Chronicle** during Night, or **Daily Chronicle / previous days** in the existing Journal tab. An explicit Night-completion request offers the optional review panel before submitting the existing completion command. Both **Continue Without Chronicle** and **Continue to Morning** use that same authorized completion path. They do not bypass its mechanical prerequisites. Automatic completion remains automatic; it does not acquire a Chronicle gate.

Generate a draft, edit its title/text, choose **Keep Edited Draft**, then **Save to Journal**. The UI distinguishes a draft, a saved Journal account and a completed quarter. Saving does not complete Night. The selected day can be previewed before mechanics are ready. Generation, failure and unsaved drafts do not block advancement. A pending request may finish after the legitimate clock transition, saving only a draft for its original selected day.

The working shared conversation queue, sourcebook library, map, sheets, dice/Push/resources, images, unified calendar, canon repository, Journal, polling, provider configuration and Quarter-Day engine remain in use. No new mechanical controller or automatic historical replay was added. Completion-intent parsing was moved unchanged into a pure shared helper so the UI offers review for the same supported completion phrases the server recognizes.

## Storage, identity and adoption

Migration **008_daily_chronicle** is necessary for persistent drafts and independent generation leases. It adds two operational tables:

- `phase7_chronicles`: one row per campaign and in-world date, containing revisioned draft, optional replacement candidate, source links and saved Journal ID.
- `phase7_chronicle_generations`: idempotent request identity, lease/status and safe provider diagnostics. A partial unique index allows only one active generation for that day.

Permanent accounts remain `Session.journal`; canon remains `campaign_memories`. An optional `knowledge.chronicle='daily'` marks the account for presentation, retrieval hierarchy and exclusion from its own generation sources. Existing B records remain readable unchanged. Calendar aliases resolve prior date labels to an existing Chronicle identity where those aliases are configured.

`phase7:daily-chronicle` requires an existing B profile and reuses its verified stopped-backup adoption checks. The schema installs transactionally and idempotently; no historical message becomes a new memory or account during adoption. The current profile, Ravenland Mysteries, assets and original sourcebooks were not modified. The older synthetic reset adapter continues to fail closed on later schemas; do not use it to reset an adopted profile.

## Selected-day sources and retrieval

Chronicle context is built from actual saved in-world references, not wall-clock timestamps or the model's recent conversation window:

- Messages with `sceneContext`, or a saved GM-turn scene reference matching that message/request ID; pending-dice notifications and application error messages are omitted.
- Public, dated individual Journal entries, excluding existing Daily Chronicles.
- Authoritative completion receipts, projected to dates, locations, weather and ordinary mechanical-field changes; raw dice, private injuries, hazards and encounter internals are excluded.
- Dated committed travel events and completed legacy day records where available.
- Relevant approved/corrected public canon, explicitly provisional proposals and rejected-record warnings.

Context is bounded: at most 72 messages sampled across the whole recorded day, 14 individual Journal accounts, 10 canon records, 6 provisional records, 4 completion receipts, 20 travel records and 4 legacy day records, with bounded text fields. The existing provider's 96 KiB guard remains. Extremely large or multilingual contexts may hit that guard and produce a visible error without a model call. Omitted/undated counts and partial-day coverage are available in the source packet. Undated legacy prose is not guessed into a date; a day with no dated evidence cannot be generated automatically. The GM may still make an explicit manual draft.

No Morning/Day activity is invented for an Evening start. A Chronicle is never a second inventory ledger. The hierarchy is authoritative mechanical/map state, corrected/approved canon, individual event/Journal records, Daily Chronicles, then supporting conversation. Claims, rumors and suspicions remain qualified. Saving neither approves proposals nor creates a memory per sentence.

Saved accounts are searchable through the existing bounded Journal retrieval. The restart acceptance recalls Elyanna's fox encounter and carved leaf motifs while explicitly avoiding magical properties or an automatic inventory grant.

## Review, concurrency and privacy

Only the actual assigned Table GM may open drafts, generate, edit or save through the authenticated API. Participants read saved public accounts through the existing Journal. The generation prompt receives only public-projected sources; private Journal entries and canon do not enter it. Existing ownership restrictions remain. The GM must avoid manually placing unrevealed secrets in a player-visible account; manual publication is an explicit GM decision.

Generating creates no permanent Journal entry. Same-ID retries return the existing result without another call. Refreshing/reading makes no provider request. Revision checks prevent concurrent writes from overwriting one another. Save receipts plus the per-day row preserve a single Journal ID. Regeneration preserves the current draft and puts the new result in a candidate until **Use replacement draft** is selected. Draft edits and replacements are audited. Saved changes have Journal-compatible before/after snapshots, so the existing Journal editor and restoration controls work. A stale draft cannot overwrite a newer Journal correction.

Chronicle generation has its own lease, independent of the shared GM response lane and completion transaction. A disconnect can recover the result by reopening. After a crashed/expired request, the previous draft remains and regeneration requires an explicit new action; no automatic paid retry occurs. Provider/configuration errors are displayed and persisted, never replaced by a fabricated account. There is no rollover transaction in the Chronicle service.

## Provider configuration and narrative refinement

The existing server-side `OPENAI_API_KEY`, `OPENAI_MODEL`, `RAVENLAND_AI_MODE`, timeout/output budget and safe diagnostics remain. Each explicit draft generation/regeneration makes at most one request through the existing SDK provider. Reading, editing, saving, refreshing, skipping and Chronicle-related advancement add zero calls.

The general GM prompt now asks for economical, varied sensory detail, peaceful character moments without constant threats, selective questions and fewer automatic menus. It explicitly avoids repetitive stock imagery and mechanical equipment/ability grants through prose. The working narrative provider path and meaningful-stakes roll guidance remain. Chronicle requests append a scoped day-account task with a 150–350-word target for eventful days and shorter accounts for quiet/partial days. There is no new prose-quality parser or enforced word-count validator.

All model tests in this task are **controlled**, including browser interception of the actual SDK transport. They are not live OpenAI judgment. No development API credential was provisioned or used for paid acceptance.

## Verification

| Check | Result |
| --- | --- |
| General/Phase 6 regressions | 608 passed |
| Original private fifth-printing PDF integration | 289 passed |
| Phase 7 regressions | 150 passed; final focused run includes one additional calendar-alias case |
| Focused Daily Chronicle integration | 13 passed |
| Chronicle SDK/browser acceptance | Passed; 4 controlled SDK requests, zero paid calls |
| Existing B memory/fixed-header browser | Passed; desktop/tablet/mobile, wheel/keyboard/touch, short-screen composer, multiplayer privacy and restart; 3 controlled requests |
| Existing A.1 narration browser | Passed; 2 controlled SDK requests, verbatim display, continuation, refresh/restart, unchanged mechanics and visible configuration error |
| Typecheck | Passed; final build also validates types |
| Production build | Passed, Next.js 16.4.3 optimized production build |

The suites overlap; their counts should not be added together. The 150-test Phase 7 run included the first 12 Chronicle cases; the final focused run added and passed the calendar-alias identity case.

The browser scenario uses three Chronicle SDK attempts (initial draft, regeneration and an intentional provider rejection) and one ordinary recall request: **4 total controlled requests, zero paid requests**. Generation disconnection, edited save, refresh/restart, participant read access, forbidden draft access, mobile fixed-header scrolling and a single normal Night→Morning transition are checked. Reading/editing/saving/skipping add no model calls. Controlled prose demonstrates wiring and source handling; live narrative quality still needs the Table GM's judgment.

Screenshots: [desktop saved Chronicle](phase7-1b1-screenshots/desktop-chronicle.png), [mobile Chronicle](phase7-1b1-screenshots/mobile-chronicle.png), [mobile provider error with accessible composer](phase7-1b1-screenshots/mobile-provider-error.png). Chromium emulation does not substitute for physical iOS/Safari or a real soft keyboard.

## Windows ZIP update

Keep the old installation and the same existing Phase 7 profile. Do not run setup, recreate a campaign, copy PDFs into a database or reupload already indexed sourcebooks.

1. Stop the server with **Ctrl+C** and stop any other writer to the profile.
2. Download the pinned ZIP linked in the completion message while signed into GitHub. Extract to a **new folder** and find its `ravenland` directory.
3. Privately copy the old `ravenland\.env.local` into the new `ravenland` directory, retaining the working server credentials and player grants. Do not share or commit it. Keep the old folder if the profile/assets live inside it.
4. Open PowerShell in the new `ravenland` directory. Use Node **24 or later**. Replace the example directory below with the absolute path of the existing directory containing `phase7-profile.json`.

```powershell
$CampaignDirectory = 'C:\Games\existing-phase7-development'
$BackupDirectory = "$CampaignDirectory-backup-before-71b1-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
node --version
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Install failed; stop here.' }
npm run phase7:backup -- --directory $CampaignDirectory --output $BackupDirectory --quiesced
if ($LASTEXITCODE -ne 0) { throw 'Backup failed; stop here.' }
npm run phase7:daily-chronicle -- --directory $CampaignDirectory --backup $BackupDirectory
if ($LASTEXITCODE -ne 0) { throw 'Chronicle adoption failed; stop here.' }
npm run phase7:ai-status
npm run dev:phase7 -- --directory $CampaignDirectory --port 3000
```

The existing profile must already have B adoption. The new command reports `milestone:"7.1B.1"`, `sessionReplaced:false`, `clockAdvanced:false`, `historicalRollsReplayed:false`. If the campaign changed since backup, stop and make a fresh backup. Do not bypass verification. `phase7:ai-status` is a non-network configuration check, not a paid test.

5. Open `http://localhost:3000` and hard-refresh all clients with **Ctrl+F5**. Keep the existing campaign and authentication. Confirm sheets, saved dice, images, books, map, clock and Journal are present. As the assigned GM, open the Journal's Chronicle control or request Night completion. Generating a real draft uses your configured paid provider as usual; it is always explicit.

### Rollback and limitations

Stop all writers. Preserve the newer profile separately, then restore the whole verified stopped backup using `backup-manifest.json`: database, profile manifest and associated image/sourcebook trees together, at their original absolute paths. Do not merge SQLite files or retain newer `-wal`/`-shm` files beside a restored database. Launch the retained old application against the restored profile. A ZIP/code downgrade alone does not restore data. Full backup rollback discards post-backup changes, so retain both copies until verified.

Very long days are sampled, retrieval is bounded rather than exhaustive semantic search, and undated legacy messages require deliberate GM interpretation. No background per-quarter summaries are generated. Pending proposals remain provisional. Saving is GM-reviewed publication, not independent proof that every sentence is true. The Chronicle cannot guarantee prose quality without live use and review; it never gains authority over the clock, map, character sheets or inventory.

# Phase 7.2 — AI GM clean slate

Branch: `feature/phase-7-narrative-gm`.

## Preservation and scope

The starting commit is **1dad7abd81db14fb0184dd984f97281c1efd1b42**, preserved as `archive/phase-7-before-7.2`. Both Phase 6 branches remain at `41a274aeb15e66aeb86c7eff3f4a8322084fa15d`. Existing Phase 7 procedural services are retained, and existing profiles are not converted. Ravenland Mysteries was not opened for mutation or reset. No Phase 7.1C real-time networking or full travel engine is included.

Before implementation, the stopped cloud profile was backed up with its database, manifest and private asset directories to `/workspace/phase7-backup-before-7.2`. Creation also makes its own verified stopped backup. The cloud source profile remains `/workspace/phase7-development` and can still be launched independently.

## Create Clean AI GM Test Campaign

The local administrator operation is:

```powershell
npm run phase7:clean -- --from $PreviousDirectory --directory $CleanDirectory --backup $BackupDirectory --quiesced
```

Stop every server writing the source profile first. All destination paths must be new; the clean directory must be outside the old profile, and the backup must be outside its database and asset paths. The operation refuses to overwrite an existing directory. A failure after profile initialization removes only its newly created destination, retaining the backup and source. An interrupted or early failed creation may leave an incomplete new directory; review it and choose a new destination rather than overwriting it.

It creates a separate database, profile ID, campaign ID and run ID. It installs existing schemas 001–008 and fresh-profile schema `009_simple_ai_gm`, which contains only command receipts and audits. `application_meta` opts this new campaign into `simple-ai-gm`. No migration runs on the source profile. The old profile must not be pointed at the clean database or have its manifest edited to imitate the new mode.

Indexed documents accessible to the source campaign are copied with stable document/chunk identities, index metadata, visibility and applicability exclusions. Full-text indexes rebuild through the existing insert triggers; PDFs are not reinterpreted or made public. Only referenced PDF files and associated or explicitly shared image files are copied into independent private storage; there are no writable hardlinks or symlinks back to the source. Another campaign's private document/image memberships are not imported. Geography and calibration are copied; when the source lacks geography, the new profile imports the existing repository workbook and map calibration. The existing map image is reused without editing it. Creation fails if V09 cannot be located on the authoritative map.

Player token hashes and character grants from the source profile's `player-grants.json`, or the configured `RAVENLAND_PLAYER_GRANTS`, are remapped only from the source campaign to the new campaign. They are written privately to the new profile's `player-grants.json`; the launcher reads that file. Table GM identity is preserved. No new player receives another character automatically. Retain the old credentials/configuration to launch the old profile. If no external grants exist, creation explicitly reports that fact: trusted local play remains available, and remote access requires an explicit administrator configuration for the new campaign. Server API credentials are not copied into profile data.

## Synthetic character baseline

The user explicitly authorized synthetic versions of Grogahx, Edrus, Elyanna and Rose Underbough rather than reconstruction of original campaign characters.

| Value | Treatment |
| --- | --- |
| Names, IDs, kin, professions, base attributes, skills, talents, character definitions | Copied from the saved initialization checkpoint when available; otherwise from the existing synthetic test sheets |
| Attribute damage | Reset current attributes to the sheet's regular/max values; missing maxima use that character's existing base attribute, never an invented original |
| Temporary conditions and injuries | Cleared; no healing procedure or historical roll is replayed |
| Inventory/equipment | Checkpoint inventory retained only when a saved initialization checkpoint exists; otherwise unverified gear, weapons, armor, helmet and coins are omitted/reset |
| No-checkpoint resource dice | Explicit synthetic Food D8, Water D8, Arrows None, Torches None |
| No-checkpoint willpower | Explicit synthetic 0 |
| Companions | Not inherited from prior sessions |
| Conversation, Journal, dice, memories, plans, requests, effects, receipts, campsite, combat and journey history | Empty in the new campaign; retained unchanged in the old profile |
| Clock/location | Morning, 1st Springrise 1165, V09 on the existing map; synthetic Clear weather |

`clean-creation.json` records exactly which path was used, source/destination campaign IDs, library counts, backup and ownership status. These values are synthetic test defaults, not verified original character values.

The new cloud profile is `/workspace/phase72-clean`, campaign `1053a580-37cd-46f5-8375-7d404fe706c5`. The cloud source had no indexed books, images or imported geography. The new profile therefore imported the existing Ravenland map. After creation, the two already attached original PDFs were uploaded and indexed through the normal Sourcebook Library service into the new profile only: Handbook 212 pages, Public Rules; GM Guide 268 pages, GM Only. The old profile's library remains unchanged. Browser acceptance uses separate disposable populated fixtures; it does not write test conversation into this clean cloud campaign. A final read-only comparison against the stopped backup confirmed the old campaign snapshots and revisions are unchanged. The new profile has 1,022 authoritative map hexes, two indexed books, and zero messages, Journal entries, saved dice, pending requests or memories.

## Simplified gameplay

The play screen keeps the campaign header, sidebar, Current Scene panel, divider, scrollable conversation, character selection/composer, compact shared dice history, sheets, map, Journal/memory and both libraries. Optional Chronicle generation lives in Journal and never intercepts Night completion or conversation. Table GM controls live in their own tab. Provider diagnostics remain available to administrators through the existing read-only CLI and stored safe per-turn diagnostics, not on the normal conversation screen.

Every ordinary player declaration reaches the shared AI GM provider path, including “We travel north”, “Grogahx makes camp”, “Everyone sleeps” and completion-like language. None of these strings creates a plan or changes time. The existing ordered-turn queue, authentication, player/character attribution, saved chat and provider errors remain in use. Missing credentials or provider failure display the actual helpful error; no deterministic adventure fallback is substituted.

The AI receives bounded current sheets, saved dice with identities/results, conversation, the authoritative clock, current map hex/adjacency, public Journal, campaign memory and relevant source excerpts. Existing structured roll suggestions and quiet memory proposals remain available. The model may select a valid associated scenery image ID from the supplied list; the server checks membership/category before displaying it. Arbitrary image IDs are ignored. These are bounded read contexts and optional narrative metadata, not authority to change clock, map, inventory or conditions. Memory proposals retain the existing optional review classification; they are not silently promoted to canon.

### Reliable tools

- **Dice:** the normal sheet roller works without an activity or request ID. Keep and legal Push retain their existing rules/effects. Results save to shared history. The AI reads them on the next ordinary conversational turn; optional explicit batch submission remains available through the retained service. Automatic procedural collection is disabled for this mode.
- **Resources:** the existing typed resource service updates a die once on 1–2 and preserves character/date/roll attribution and retry receipts. The per-day receipt prevents duplicate consumption, but creates no conversation or quarter gate. Simplified resource rolling does not require a procedural PDF-review form; the existing step-down algorithm remains covered by original-source regression tests. No automatic restocking occurs.
- **Conditions:** actual Table GM can apply/remove Cold, Hungry, Thirsty or Sleepy with a short ruling reason. Removing Cold changes that condition only, leaving attribute damage, inventory and unrelated conditions intact. It does not invoke warmth evidence or recovery procedures.
- **Clock:** actual Table GM clicks Advance Quarter-Day with a reason. The existing calendar arithmetic advances exactly once, increments elapsed quarters and records an audit and idempotent receipt. No supplies, sleep, encounter, recovery or weather procedure runs. Subsequent AI turns receive the new clock. Prose mentioning dawn cannot change it. The Chronicle reads these explicit advance audits as authoritative dated transitions, including Night-to-Morning.
- **Map:** Table GM placement validates an actual hex through the map service, records the location and terrain, spends no time and claims no completed journey. AI movement remains a proposal until this explicit operation is used.

Condition, clock and map operations require the matching profile/run, actual Table GM, character access, current campaign revision and operation ID. Stale, conflicting and ordinary-player commands fail without changes; exact retries return their original receipt. Controls reject scene changes during a currently processing AI turn.

### Retained but disabled procedures

The legacy activity-planning, procedural request binding/recheck/reconciliation, daily-needs gates, exceptional adjudication, automatic effects/completion and test reset are inaccessible in simplified gameplay. Service-level guards reject their mutation commands for this campaign, even if a caller bypasses the hidden UI. Background automatic collection, verified stationary effects and automatic completion return without acting. The normal roller accepts only unlinked Roll, Keep and Push. Legacy Phase 6 gameplay remains blocked by the existing Phase 7 boundary. These services continue working in their original profiles; their code and histories were not deleted.

## Validation and remaining acceptance

- Original-PDF retrieval regression: **608 general tests and 289 real-PDF tests passed**, using the actual private fifth-printing books.
- Six focused integration tests cover clean creation from a profile with unresolved activity state, scoped private sources and image reuse, ordinary natural actions, GM permissions/once-only corrections, normal dice/Push/resources, the actual npm entrypoint and ownership remapping, and Night-to-Morning Chronicle evidence.
- The controlled Chromium session demonstrates scene introduction, investigation/roll suggestion, actual sheet roll, interpretation of the saved result, a direct Cold ruling/removal, one quarter advancement, optional approval of a recorded discovery, restart and recall with current clock/map/dice/memory. It also demonstrates a valid associated scene image, checks mobile rendering and hidden procedural UI, and sends actual HTTP commands to the disabled planning, completion, reconciliation and procedural-roll endpoints; all reject without changing the campaign. Screenshots are explicitly named `controlled-*` under [phase72-screenshots](phase72-screenshots).
- Controlled browser checks passed: the simplified session uses five controlled SDK responses; the retained shared-play regression uses four; the independent automatic Chronicle regression uses one, with no manual text entry and an unedited Save to Journal. None is a paid provider call. Typecheck, Next.js 16.4.3 production build and the full Phase 7 regression (**174/174 tests**) passed.
- **Live-provider acceptance remains BLOCKED / UNVERIFIED.** The non-network status check reports OpenAI `gpt-4.1-mini`, `configured:false`, `credentialsValidated:false`, `providerRequestMade:false`. No paid calls were made. Controlled fixtures do not prove genuine AI storytelling, source judgment or continuity.

To perform live acceptance, provision development-only server credentials privately and explicitly authorize the paid development session. Start the clean profile and follow the 12 requested session steps manually using the normal interface; record safe provider request IDs and model status. Do not preload `phase72-runtime.mjs`, set `RAVENLAND_CONTROLLED_PROVIDER`, or treat a controlled screenshot as live evidence. Do not paste the key into chat. The live Daily Chronicle test remains separately guarded; this phase does not retroactively establish its earlier unverified live acceptance.

Limitations: no full travel or combat automation, real-time multiplayer milestone, autonomous mechanical mutations or automatic weather advancement. Inventory/other mechanical rulings still use existing authorized sheet controls. Source retrieval is bounded, and scenery selection uses existing associated images rather than image generation. Without a configured campaign phase calendar, the existing calendar utility retains explicit offsets at an unknown phase boundary rather than inventing its length; the initial 1st Springrise session requires no calendar review. New multiplayer synchronization can build on persisted IDs, revisions, attribution and receipts.

## Exact Windows ZIP installation

1. Download the Phase 7 branch ZIP and extract it to a **new code folder**. Retain the old code folder and profile. Open PowerShell in the extracted `Forbidden-Lands-...\ravenland` directory. Use Node.js 24 or newer.
2. Stop all existing Ravenland servers before the backup/create command. Copy your existing `.env.local` privately into the new code folder. Keep API keys and original PDFs outside GitHub/public assets.
3. Replace the first path below with the existing isolated Phase 7 profile directory containing `phase7-profile.json`. Do not use Ravenland Mysteries. Choose new sibling paths for the other two directories.

```powershell
npm ci
$PreviousDirectory = 'C:\Ravenland\your-existing-phase7-profile'
$CleanDirectory = 'C:\Ravenland\phase72-clean'
$BackupDirectory = "C:\Ravenland\phase7-before-clean-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
npm run phase7:clean -- --from $PreviousDirectory --directory $CleanDirectory --backup $BackupDirectory --quiesced
npm run phase7:ai-status
npm run dev:phase7 -- --directory $CleanDirectory
```

Creation is the one **Create Clean AI GM Test Campaign** operation: it backs up and creates the separate profile, and prints the creation report. Do not run setup/reset/adoption commands on the old campaign to imitate this operation. If creation reports missing map data/assets or fails, correct that reported input and choose a new backup path for the next attempt; do not overwrite your source.

Open the `/campaigns/<new-campaign-id>/play` URL printed by the launcher and hard-refresh. Select a character and ask the GM to introduce the scene. If the server reports missing AI configuration, provision `OPENAI_API_KEY` in `.env.local`, optionally set `OPENAI_MODEL` and `RAVENLAND_AI_MODE=openai`, then restart. The status command itself makes no API call. Actual requests incur provider usage and must have development authorization.

To return to the old V09 campaign, stop the clean server and launch the retained old profile with its own code/configuration:

```powershell
npm run dev:phase7 -- --directory $PreviousDirectory
```

Do not merge the two databases or move one profile's manifest into another. To restore a backup, stop every writer, retain both current profiles, and restore database, matching manifest and image/PDF assets together at the original absolute paths using `backup-manifest.json`. A code ZIP alone is not a data backup. Never leave newer WAL/SHM files beside a restored database.

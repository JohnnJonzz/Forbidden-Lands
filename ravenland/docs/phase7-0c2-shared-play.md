# Phase 7.0C.2 — Shared tabletop play

Implemented on `feature/phase-7-narrative-gm`, based on C.1 commit `383aded097048377c23f53b4ff073e4f3b064718`. The completion message links the final pushed commit. Both Phase 6 references remain at `41a274aeb15e66aeb86c7eff3f4a8322084fa15d`. Ravenland Mysteries and the existing V09 profile are not modified during development.

## Normal play

Shared play is an explicit, backup-verified adoption for the existing profile. Once adopted:

1. Declare activities in conversation or the optional planner. The GM asks for ordinary skills by character.
2. Use the existing character sheets. Select a skill, adjust the pool as appropriate for your table, and roll. **No separate procedure selection or exact pool match is required.** Advanced binding remains in a closed disclosure.
3. A unique character/skill intention collects the new result automatically. Known Camp, Forage, Watch and follow-ups retain the existing arithmetic and consequences. The selected pool is recorded as player-selected, rather than falsely claiming every adjustment has a printed equipment bonus.
4. Failed rolls still offer the meaningful Push/Keep and talent decisions. Nothing silently spends WP or chooses Push. Unknown/ambiguous mechanics keep their saved results and can be accepted as a Table GM narrative adjudication, rather than blocking the whole quarter for a missing adapter.
5. Requested results collect into one GM batch. The first wave is sent after Push/Keep choices, so the GM can explain and request any follow-up wave. Alternatively, expand **Recent campaign rolls**, select several actual saved results, and **Send selected rolls to GM**. Submitting evidence does not create dice or replay mechanical costs. Deliberate later discussion of saved results is allowed; automatic collection claims each result only once.
6. Complete through conversation or the single Complete Quarter-Day action. There is still only one clock transaction and completion receipt. Optional automatic completion uses the existing Table GM-authorized preference and waits for outstanding choices.

The shared panel stays compact: history, ordinary completion, and optional Table GM rulings. Technical source/binding details remain under Advanced. Narrative prose does not update authoritative attributes, resources, inventory or clock values.

## Shared history and AI GM

Campaign history uses the existing saved dice, including original/final faces, skill, resource or activity label, Push, attribute/gear damage, WP, timestamp and quarter. Historical quarter identities are recovered from their recorded activity where available; missing historical information is not invented. Older rolls remain accessible through Show older rolls.

The AI receives current structured attributes/skills, damage and conditions, talents/WP, gear/weapons, resource dice, usable provisions, permitted critical injuries, assignments, location/date/quarter/weather, recent saved dice and relevant indexed rules. Character backgrounds are not copied into this mechanical context. Ordinary-player contexts exclude private GM rolls and other owners' injuries; private hazards are not disclosed in ordinary outcome summaries. Rules retrieval uses the caller's authorized source scope. Source bodies are neither committed to Git nor copied into batch audit packets.

Conversation is no longer limited to a deterministic planner with a scenery-only narrator. The configured AI GM can converse, describe the scene and request skills naturally. Structured roll requests identify character/skill intentions, and unambiguous new saved results collect automatically. It cannot manufacture dice, spend resources, select Push, generate full random encounter mechanics, or advance time through prose. Typed, authenticated service operations handle resources, provision sharing, explicit GM adjustments, adjudication and clock changes.

A batch claims its evidence before making one provider attempt. Receipts prevent duplicate submissions on retry. A factual fallback is durable before that attempt; failures/restarts do not reroll, reapply costs or automatically repeat the provider call. Controlled tests are distinguished from live-provider quality: no paid OpenAI call is claimed.

## Food and Water

The existing Journey consumption checkpoint and effective-date/quarter policy are authoritative. The UI announces supplies when due, including an overdue checkpoint, rather than assuming every campaign uses Night. Explicitly consuming earlier in the day is allowed and counts toward that day's need.

Click the Food or Water resource button on each sheet. The server reads that character's actual die, generates and saves the result, and immediately steps it down on **1–2**: D12 → D10 → D8 → D6 → None. D6 exhaustion is recorded. The original fifth-printing Handbook's resource-die paragraph verifies this calculation (printed p. 38 / physical PDF p. 42). Resource dice never Push and do not create routine daily procedure requests.

The daily ledger is unique to campaign/run/date/character/resource. An ambiguous retry uses the same saved receipt. Already satisfied needs cannot consume a second die accidentally. A later actual meal can satisfy an explicitly unmet need without reapplying an earlier hungry/thirsty decision. Existing recorded satisfaction is honored; historical dice are not replayed on adoption.

Tracked safe provision units can be used or shared by explicit declaration through the compact provision control. The exact unit and recipient are recorded, the unit is deducted once, and a different resource is never substituted. Poisonous/unknown provisions and uncertain older raw food are not consumed automatically. Generic free-text gear descriptions are not silently converted into food units.

Buttons wait for the prior save acknowledgement, so rapid Food/Water clicks do not drop a request. Related daily results go to the GM together, rather than making one AI request per character.

## One Quarter-Day authority

The existing C completion transaction still writes clock/calendar, outcomes, consequences, Journal, message and receipt together. Shared play changes the policy presented to the players; it does not add another clock engine or call a legacy journey handler.

The Table GM can say **“That's everything for the Night. Advance to Morning.”** Completion checks the current quarter, supplies, actual pending choices and major consequences. Questions, negation, historical statements and requests to skip a quarter do not advance time. A Table GM can accept a described unsupported outcome as an explicitly labeled adjudication; it is not recorded as a printed automated success or an invented yield.

Sleep/Rest retain supported recovery calculations, actual conditions and campsite constraints. Unrecorded shelter, actual unresolved danger and fatal needs are meaningful matters for the GM, rather than hidden technical approvals. An adjudication does not silently choose a Push, spend talent WP, share supplies or consume an unknown provision. The optional unmet-needs checkbox is an explicit decision, not a default.

## Image library diagnosis and restoration

The Phase 6 Image Library already used `campaign_images` associations and private files selected by `RAVENLAND_IMAGE_DIR`. Phase 7's launcher intentionally points that storage at its isolated profile; the B/C navigation omitted the library UI.

Read-only inspection of the current **cloud** V09 profile found **zero campaign-image associations and zero files** in `/workspace/phase7-development/images`. This is not an inspection of the user's Windows profile, and does not imply that old Phase 6 artwork was deleted.

The familiar Image Library is restored in navigation. Existing associated portraits, uploaded artwork and generated scenes in the same profile remain browseable with their categories and URLs. A Table GM can Show scene image in the conversation; the saved message references the existing campaign image, and survives restart. Maps retain their existing read-only interface and associations.

If older artwork lives only in the separate Phase 6 profile, use the Image Library's existing upload/preview/category controls to adopt the original PNG/JPEG/WebP files into Phase 7, then select the portrait or scene explicitly. This supported path creates image-library associations and verifies file types/sizes; it does not copy campaign database rows, overwrite the profile, or retarget historical references silently. Keep the old profile and backup. New AI image generation is not added by this patch.

## Rules Library authorization

An authenticated actual Table GM can open the Rules Library normally in shared play. The server verifies the existing local controller proof or configured player identity and actual campaign GM assignment. It does not trust a client checkbox, Host header or character name. The UI does not require repeated manual administrator-token entry for that authorized identity.

Sourcebook uploads, indexing, classification, deletion and compendium actions retain server authorization. Existing administrator-token access remains supported. Anonymous/ordinary players cannot use the privileged library API or download private PDFs through this change. No administrator secret is embedded in code or saved in the browser to bypass authorization. Hosted deployments retain their authentication boundary.

## Explicit adoption, preservation and rollback

Migration **005_shared_play** adds mode/adoption metadata, a daily consumption ledger, batch/submission receipts and command receipts. The ordinary upgrade command does not adopt a campaign. The dedicated command requires a stopped backup of the exact profile, verifies its hashes and database snapshot, and checks that the current session still matches that backup before adoption.

The adoption stores the baseline saved-roll IDs; it does not replay their effects, reverse their resource changes, delete requests, reset Evening, replace the party, create a campaign, or clear checkpoints. Prior strict procedures remain available as history/Advanced evidence. New shared rolls use the same saved-dice engine. Test reset uses the existing C adapter and a new run identity; shared receipts are archived and scoped to the run, so old commands do not mutate the restored run.

To reverse adoption, stop the server and restore the verified database, profile manifest and asset directories together from the backup. Verify hashes first and restore to the matching configured paths. A Git checkout alone is not a data restore. Do not merge arbitrary database records across Phase 6 and Phase 7 profiles.

## Exact Windows update and adoption

Stop the running server with Ctrl+C. In PowerShell, replace both example paths with the **existing** checkout and profile:

```powershell
$Checkout = 'C:\path\to\Forbidden-Lands'
$Profile = 'C:\path\to\phase7-development'
Set-Location $Checkout
git status --short
git switch feature/phase-7-narrative-gm
git pull --ff-only origin feature/phase-7-narrative-gm
Set-Location (Join-Path $Checkout 'ravenland')
npm ci
$Backup = "$Profile-backup-before-7c2-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
npm run phase7:backup -- --directory $Profile --output $Backup --quiesced
npm run phase7:shared-play -- --directory $Profile --backup $Backup
npm run dev:phase7 -- --directory $Profile --port 3000
```

Stop on any failed command and preserve local edits reported by `git status`. The current C.1 profile already has migrations 001–004; do not rerun setup. Open http://127.0.0.1:3000 and Ctrl+F5, including open character windows. No synthetic reset, replacement party or sourcebook re-upload is required. The existing Windows Evening remains intact until you make new rolls or complete it through the saved operation.

## Validation

The Phase 7 regression suite passes **106 tests**, including **14 focused shared-play cases**. TypeScript verification passes. The complete general suite passes **608 tests**, and the required original private-PDF suite passes **289 tests**. The optimized production build and five Chromium suites pass: shared play, Cold follow-up repair, stationary completion, sourcebook upload, and hosted authorization. The exact pushed SHA is in the completion message. Focused tests cover verified adoption without historical replay, immediate resource depletion/exhaustion and idempotent retry, free Endurance/Gear/Push, ordinary unambiguous activity collection, GM adjudication, actual provision sharing, private structured sheet context, AI-requested collection, safe natural completion and Night-to-Morning resource/calendar behavior. The original private fifth-printing PDFs are used for integration.

The desktop/mobile Chromium acceptance uses actual character-sheet controls, HTTP services and database receipts:

- Four characters' eight Food/Water rolls update the actual resource dice immediately and go to one consolidated GM batch.
- Make Camp, Forage and Watch roll normally and collect once; Rest uses the established mechanics.
- Free Endurance with a selected Gear Die saves and Pushes legally without procedure matching.
- Evening completes once. Sleep and daily needs then complete Night once into Morning, with saved Journal/clock state.
- Rules Library opens without a token prompt for the authorized local Table GM.
- A pre-existing associated scene image displays and survives restart.
- Saved dice, resource values, scene references and clock survive a full server restart.

That acceptance makes **four controlled SDK calls**: an activity batch, the Evening transition, a supplies batch, and the Morning transition. It makes zero per-character/per-die AI calls and zero paid OpenAI calls.

[Shared history on desktop](phase7-0c2-screenshots/phase7c2-shared-history-desktop.png) · [Morning after restart on mobile](phase7-0c2-screenshots/phase7c2-morning-mobile.png)

Full random encounter scenes, travel/navigation, new combat systems and automatic generation of new scene artwork remain outside this patch. Missing specialized adapters can be adjudicated as tabletop rulings; the application does not falsely claim their mechanics have been automated.

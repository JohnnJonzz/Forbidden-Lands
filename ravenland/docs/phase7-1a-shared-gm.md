# Phase 7.1A — Shared conversation and current context

Branch: `feature/phase-7-narrative-gm`. Based on `b6f61882e6dcbc0e8a6b046eed73db7ce2edb53a` (7.0C.2). The completion message links the final pushed commit. Phase 6 references stay at `41a274aeb15e66aeb86c7eff3f4a8322084fa15d`.

This is the first milestone in the supplied Phase 7.1 plan. It is not completion of 7.1B–D or the final full-adventure acceptance standard. Development and browser testing use disposable profiles. Neither Ravenland Mysteries nor the existing cloud development campaign is adopted or reset automatically.

## Shared conversation

Migration `006_shared_gm` adds an explicit campaign opt-in and durable response queue. Chat, saved-roll batches and committed quarter-transition narration share one per-campaign response lane. SQLite enforces a single processing response. Provider calls run outside database transactions; the queue does not lock the database while waiting for OpenAI.

Player messages are saved before calling the model. Each new freeform message records the authenticated player, character, timestamp and scene reference. Dice messages acquire the same attribution at the existing roll commit, and shared dice history projects that authenticated player ID. Older rolls with no recorded player keep an unknown author rather than inventing one. GM replies have timestamps and request references. These are optional additions to the existing `Session.messages` schema; historical messages retain their original data. There is no second chat transcript or replacement activity ledger.

Request IDs are bound to player identity, character, campaign, run and input. Retries return the durable result without another provider call or duplicate message. A queued response builds context after its predecessor finishes. If the date, quarter, hex or activity changes while narration is pending, the late reply is rejected. Saved dice and already committed mechanical effects remain intact. Expired responses are marked interrupted on the next write; reads expose the interrupted status without changing the database. Interrupted provider calls are never automatically replayed after restart.

The opted-in play page puts the scene and conversation first, followed by optional dice and activity controls. It shows message timestamps and keeps historical planner events in the Journal instead of interleaving a second planning transcript into current chat. Saved replies are not repeated as a temporary status message.

The old planner previously classified any mention of a character as an activity declaration. In this mode, incomplete declarations such as “Elyanna listens carefully” reach the GM. Complete party activity plans continue through the existing checked planner. Character ownership and Table GM authority are not widened.

## Structured context and permissions

The existing shared GM adapter receives:

- Current date, quarter, authoritative hex, location, terrain and weather; a compact occupied-campsite summary and existing activity assignments.
- Current party identities, kin, professions, attributes, skills, conditions, resource dice, willpower, bounded equipment, weapon, armor, talent and accompanying-creature summaries.
- The last 24 conversation messages, up to 24 saved dice summaries, and selected actual roll outcomes for a batch.
- Up to four existing indexed source excerpts, selected through the existing authenticated visibility policy. Source bodies are ephemeral and are not stored in the queue or committed to Git.
- Up to six Party Known approved/corrected memories through the existing memory repository, plus six recent shared Journal entries. These are read-only inputs; new canon and Journal workflows belong to 7.1B.

The group model context excludes private backstories, injuries, gear notes, talent descriptions, hidden hazards, GM-only campsite dice and arbitrary campaign settings/house-rule text. Another player's gear notes are also excluded from the opted-in shared view. Existing own-sheet and Table GM access remain available through their authorized interfaces. No character-specific or GM-only memory is included in the group response context.

Lists and histories are bounded; the structured provider payload has a hard 96 KiB ceiling. Oversized context falls back without making a provider request. There are no new autonomous state-writing model tools. The model can request rolls by character and skill, but cannot choose Push/Keep, spend WP, consume supplies, move the party, advance time or commit injuries through prose. Existing typed services remain authoritative.

## Services reused and retired paths

Reused: the C.2 GM adapter, sourcebook library, existing memory repository, `Session.messages`, normal sheet roller, saved dice/Push receipts, automatic batch collection, stationary completion, unified calendar, test-run isolation, profile verifier and hash-checked backup adoption.

Only in the opted-in mode, the independent transition-model adapter is replaced by the same shared GM adapter and serialized lane. Old profiles retain their previous behavior. No old dice, sheet, resource, journey or combat implementation is removed.

## Synchronization, map and artwork

Connected authenticated clients continue to poll the existing APIs. Queue changes now refresh the presentation, pending responses have a visible status, and a temporary connection loss keeps saved state and reconnects without an unhandled polling rejection. This is not SSE/WebSockets; server-driven synchronization and the full multiplayer acceptance matrix remain 7.1C.

The current location comes from the saved campaign. Full permission-aware map querying and AI image capabilities remain 7.1D. Existing read-only map, Image Library, portraits, scene images and Table GM sourcebook administration are reused unchanged. No new artwork is generated and no map travel is performed.

## Adoption and Windows instructions

Use the existing Phase 7 checkout and profile. Stop the running server with Ctrl+C. Do not run campaign setup, create a new campaign, or select a synthetic reset. In PowerShell, replace the example paths:

```powershell
$Checkout = 'C:\path\to\Forbidden-Lands'
$Profile = 'C:\path\to\phase7-development'
Set-Location $Checkout
git status --short
git switch feature/phase-7-narrative-gm
git pull --ff-only origin feature/phase-7-narrative-gm
Set-Location (Join-Path $Checkout 'ravenland')
npm ci
$Backup = "$Profile-backup-before-71a-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
npm run phase7:backup -- --directory $Profile --output $Backup --quiesced
npm run phase7:shared-play -- --directory $Profile --backup $Backup
npm run phase7:gm-foundation -- --directory $Profile --backup $Backup
npm run dev:phase7 -- --directory $Profile --port 3000
```

Stop if a command fails. Preserve any edits shown by `git status`. The shared-play command is idempotent for an already adopted C.2 profile. The foundation command requires that adoption and validates the exact stopped backup through the same verifier. It installs only migration 006 and a mode row; it does not replace the session, replay old rolls, alter the calendar, advance the quarter, reindex sources or reset the party. Open http://127.0.0.1:3000 and hard-refresh the play page and character windows.

Existing server-side OpenAI settings continue to apply. For separate players, retain the existing authenticated player grants, actual Table GM assignment and a properly authenticated HTTPS deployment. The local controller launcher is not an Internet authentication solution. This queue requires the existing persistent Node/SQLite deployment; it does not add a background worker or serverless hosting support. If an interrupted request has been finalized as interrupted, inspect the saved conversation and make a new follow-up message rather than replaying an unknown provider response.

To roll back, stop the server and restore the verified pre-adoption database, matching profile and asset backup together. Checking out old code alone does not restore data.

## Validation and limits

The focused tests cover missing-backup refusal, unchanged session on adoption, simultaneous submissions, identity-bound retries, recent conversation/current sheet context, private-note exclusion, no clock changes from narration, interrupted requests without replay, read-only status queries, predecessor context and stale-scene rejection.

The Chromium test uses four different authenticated player sessions with one character grant each. It starts at Night in V09/Dark Forest with Elyanna keeping watch and the others sleeping, uses the existing sheet's Scouting controls, checks that the actual saved result reaches the shared response, checks all four timelines, rejects cross-character access, and restarts the server without another model call or changed saved state.

The OpenAI SDK transport and RNG are controlled test fixtures. These are real browser, HTTP, sheet, indexing and SQLite paths, but **zero paid/live-provider calls**. This is not a claim that the final full AI GM adventure acceptance test has passed. Reviewed autonomous mechanical proposals and meaningful-event Journal/canon workflows are still to be completed in 7.1B; the browser scene does not claim those parts.

The final validation includes the Phase 7 regression suite (**112 tests**, including six new foundation cases), **608 general tests**, **289 original private-PDF tests**, TypeScript verification and an optimized production build. Chromium checks include the four authenticated player scene, the existing C.2 desktop/mobile resource/Push/completion/image/source-library workflow, and hosted authorization. The measured scene makes **two controlled SDK calls**, with both structured contexts **under 8 KiB**; refresh and restart make no further calls. Controlled injected narrators in unit tests are not reported as live-provider calls.

[Desktop scene](phase7-1a-screenshots/phase71a-shared-scene-desktop.png) · [Mobile scene](phase7-1a-screenshots/phase71a-shared-scene-mobile.png)

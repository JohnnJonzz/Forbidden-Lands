# Phase 7.4.2a — Final recovery fix

## Confirmed blocker

The previous recovery classifier applied an anchored question-opener expression directly to `query.trim()`. It accepted `was ...` but rejected **`GM, was ...`**. The exact supplied Windows question therefore returned `null` at the first question-intent check in `geography/clarification.ts`. Explanation construction and explanation validation were never reached. The previous regression used a paraphrase without the direct address and missed this case.

This is distinct from `recoverableAttribution` in `shared-play.ts`, which classifies the rejected **provider attribution**, not the player's question. The v2 validator's rejection remains correct.

The supplied Windows evidence identifies campaign `0c905858-9c39-4172-8a9b-a192ae549cf4`, failed request `5f356726-5191-4d23-9195-fc0bd56b96ad`, simplified mode, a rejected geographic attribution and one HTTP-200 provider call. No remote Windows database was accessed during this development. The old receipt has no per-gate recovery trace, so it cannot retrospectively prove every other gate's value. The question-intent failure follows directly from the installed code and exact supplied input. A disposable reconstruction independently checks the remaining gates using the reported evidence shape; it is not represented as a copy of the Windows database or original message bodies.

## Independent gate trace

The controlled reconstruction uses the **verbatim** player question:

> GM, was the small creek east of Q32 recorded on the original campaign map, mentioned by Elda, or introduced during your earlier narration? Please distinguish verified sources from previous descriptions. We are only clarifying the record, not taking any action.

It stores Q32/Day/1st Springrise 1165, radius-two map records with no waterways, supported Dark Forest at Q30/P31, no original creek-related NPC speech, and three separately labeled synthetic earlier GM descriptions. No independent creek feature/Journal evidence is introduced. The actual captured public audit has `mapped: []`, `npcDialogue: []` and multiple `priorNarration` entries.

| Gate | Controlled result |
| --- | --- |
| Simplified mode | true |
| Rejected source attribution | true |
| `geography_disclosure_conflict` error | true |
| No world transition | true |
| No committed journey transition | true |
| No attached rolls | true |
| Question intent | **false before fix; true after direct-address normalization** |
| Source clarification intent | true |
| No action request | true; “taking” does not match the old whole-word “take” guard |
| Single geographic subject | true: creek |
| Matching captured public audit | true |
| Evidence-only explanation construction | true when evaluated independently |
| Existing geographic validation of explanation | true when evaluated independently |

## Minimal correction and diagnostics

Only a leading `GM,`, `GM:` or equivalent `Game Master` address is normalized before classification. The original player message supplied to the provider and saved in conversation is unchanged. Action, subject, evidence and provider-error guards remain in place. No new model call, retrieval, workflow or interface is introduced.

Recovery analysis now reports independent booleans. The existing batch stores `presentationRecoveryDiagnostics` with version `geographic-clarification-v2`, `checks`, and `blockedBy`. These diagnostics are exposed only through the existing actual-Table-GM diagnostic, not the player conversation API. Missing source data or validation failure remains a reason to refuse recovery. Old receipts are left unchanged and therefore do not acquire these fields retroactively.

The explanation still distinguishes original records from narration and now explicitly permits an unmapped creek as possible local GM-created fiction. It does not establish a feature, testimony or discovery. The rejected provider reply stays null; its prose and metadata do not enter accepted narration, knowledge, Journal or visual capture. Its error, rejection verdict, digest and provider diagnostics are preserved. The saved batch remains `provider_error`, while the player-facing response is `planned` with `providerError: null` and only the safe explanation. Replay uses the same receipt/text without another provider call.

Changed implementation files:

- `src/server/geography/clarification.ts`: narrow direct-address normalization and independent construction/classification checks.
- `src/server/gameplay/shared-play.ts`: evaluate outer gates independently and save GM-only recovery diagnostics.
- `src/server/geography/diagnostics.ts`: expose those saved diagnostics to the existing authorized diagnostic caller.

Regression files:

- `tests/fixtures/q32-clarification.ts`: exact question and disposable evidence-shape reconstruction; clearly labeled synthetic narration bodies.
- `tests/geographic-live-attribution.integration.ts`: old-regex reproduction, independent checks, saved rejected receipt, unchanged state/history, one call and replay.
- `tests/geographic-provenance-browser.cjs`: `--exact-q32` acceptance through the actual conversation HTTP API as an ordinary authorized player, GM-only diagnostics, refresh/restart and state preservation.
- `tests/fixtures/geographic-provenance-runtime.mjs`: controlled HTTP-200 provider response for that exact question; no paid network call.

## Validation

Passed: **258 Phase 7 regression tests**, **19 focused attribution/provenance tests**, followed by all **7 controlled attribution tests** after adding negative diagnostic checks; the exact-question test was also rerun after asserting the precise Q32/Day/date receipt scene. The two controlled browser modes passed: the existing six-message regression and `--exact-q32` (one provider call, HTTP-200 original reply rejected, player HTTP API recovered, GM-only diagnostics, idempotent replay, refresh, restart and unchanged gameplay). Typecheck and production build passed.

No paid API calls or live Windows modifications were made. These tests reconstruct the supplied diagnostic's evidence shape, not undisclosed Windows records or original narration bodies. PDF retrieval/context selection were not changed, and the separate private-PDF retrieval suite was not rerun for this presentation correction.

## Windows update and verification

1. Stop the existing server with **Ctrl+C**. From its current `ravenland` code folder, take the normal stopped backup to an unused output folder:

   ```bat
   npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-742a-Final-Recovery" --quiesced
   ```

2. Extract this commit's ZIP into a separate code folder named `Ravenland-742a-Final-Recovery`, containing `ravenland`. Copy your existing private `.env.local` if used, retaining its absolute asset paths. Keep the existing sandbox database, map, images and sourcebooks in place.
3. With Node 24, run in Command Prompt:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Ravenland-742a-Final-Recovery\ravenland"
   npm ci
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

   No reset, adoption, migration, import or reindex is required. If using a production server, rebuild this source with `npm run build` before launching with your existing profile settings.
4. Refresh with **Ctrl+F5**. As the actual Table GM, open this read-only path on the running application's origin:

   ```text
   /api/gameplay/geographic-diagnostics?campaignId=0c905858-9c39-4172-8a9b-a192ae549cf4&hex=Q32&query=creek&npc=Elda&turn=5f356726-5191-4d23-9195-fc0bd56b96ad
   ```

   This makes no provider call. Verify the new `runtime.codeDirectory`, existing sandbox profile and `geographic-attribution-v2`. The **old** receipt remains rejected with its old recovery fields; this update intentionally does not rewrite history or reprocess that receipt. Inspect the installed `clarification.ts` for the leading-GM normalization if checking code offline.
5. The controlled reproduction must pass before any optional paid live acceptance. Its development command is `npm run test:geographic-provenance:browser -- --exact-q32`; it uses disposable test profiles, controlled SDK transport, the private Handbook test fixture and a local Chromium installation. It neither targets the sandbox nor needs a real API key. The report below records the development result; you do not need to rerun it against your live profile.
6. If you choose live acceptance afterward, submit the exact question once as a **new** normal conversation message. This is one normal configured-provider request. A truthful provider answer displays normally. If attribution is rejected, inspect `turn=last`: the original error/verdict must remain, while `presentationRecovery` contains the safe text and `presentationRecoveryDiagnostics.blockedBy` is empty. Every `checks` boolean should be true. If recovery is refused, report those condition names; do not repeatedly issue paid requests to diagnose it.
7. Confirm refresh/restart preserves the answer, historical messages stay intact and Q32, Day, date, weather, sheets, dice, Journal and discoveries are unchanged. Do not force the provider to fabricate a false claim merely to trigger recovery.

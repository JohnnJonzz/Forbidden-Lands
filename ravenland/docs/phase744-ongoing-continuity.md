# Phase 7.4.4 ongoing encounter and saved-roll integrity correction

## Findings and evidence limits

The live Q30 encounter, original D66 42/entry 1, saved presentation and existing rolls were not opened or modified during development. This cloud workspace has no access to the Windows sandbox. Request `80fcccb2-e192-434a-9c3c-eea633ac2b39` and its original rejected draft were not attached. Its quoted error is the inspected branch's exact normalized-opening restart guard, not a check for generic words such as “red mist.” That guard requires the complete normalized source opening. Controlled tests accept ordinary swirling-red-mist continuation and reject an actual complete restart. They are not presented as inspection of the original Windows draft.

### Confirmed sheet/UI defect

The pre-fix embedded sheet kept `savedRoll`, the previous result display and its Attach button when another skill was staged. Attach correctly serialized the saved record's UUID; it did not use the new staged skill. This allowed a newly staged Survival pool to coexist with an active Attach control for an older Lore/Crafting result.

A browser audit served the actual `0e25eae` bridge against a disposable profile, clicked Lore, rolled it, then clicked Stage Survival and Attach. It reproduced an attachment referencing the actual saved **Lore** pool, with no new Survival roll executed. The fixed rendered controls pass the corresponding scenario for Survival, Lore, Crafting and Scouting, rapid consecutive selection, old history, character switching, close/reopen and refresh.

Thus the reproduced defect is a stale saved-result target, not corruption that changes a Survival roll into Lore after generation. Whether both live incidents followed this path remains unconfirmed without those particular saved IDs/payloads. Do not relabel an existing Lore/Crafting record to match the player's intention. The read-only inspector below reports the actual original/final pools for the user's records.

### Confirmed encounter-context defects

Although the existing `presented` status was recognized, the old context still supplied the complete opening and an unconditional instruction to reproduce it. The prompt similarly emphasized opening ownership without a clear introduction/continuation distinction. This invited a restart that the validator then correctly rejected.

An audit using the actual original uploaded Guide also found the old generic private reader returned **null** for Blood Mist. Its opening tail was found, but the 1,590-character range to the first literal terrain footer overlapped entry 3's opening marker; the intentional cross-entry safety check rejected it. The dedicated private encounter field therefore contained no Blood Mist procedure. Other generic retrieval passages might vary by request; without the original provider context we cannot claim precisely what incidental excerpts the live model saw.

The correction keeps that generic reader's safety check. A reviewed Blood Mist adapter reads only its bounded main paragraph and split Insight/Empathy/Broken/Bloodling continuation from the already indexed original Guide, plus the bounded conditional Bloodling reference/statistics/attack section. No original PDF reindex is needed. The actual source, not the user's paraphrase, supplies the instructions. Orc procession, slaver trap, named insulter and forest-fire cases retain their own bounded original instructions and distinct identities/conditions.

## Implementation

**Introduction versus continuation:** new selections receive the existing one-opening introduction contract. Presented encounters receive `mode: continuation`, no `opening`, established public scene/presentation data, current verified rolls, original lookout evidence, source-private procedure and bounded recent progress. The narrator is explicitly told to continue rather than restart. The server privately checks the persisted original opening to reject reliable exact restarts, permitting ordinary references to the mist.

**Narrow single-call recovery:** if a presented Blood Mist continuation repeats the exact opening despite the new context, a verified Scouting-only attachment can receive a truthful application acknowledgement of its saved result and the still-unresolved Move escape. It requires the selected source to remain verified, successful lookout detection, no movement/time/world transition and the precise restart-validation reason. It does not invent a detour, copy rejected prose, accept rejected metadata or call a second model. Other errors remain honest errors. The original provider rejection and recovery eligibility diagnostics remain in the receipt.

**Progress uses the existing encounter receipt:** bounded accepted actions/verified roll evidence, escaped/trapped character IDs and consumed roll revisions are optional JSON fields in the existing history row. No competing encounter table or controller is added. The model sees only recent bounded actions, not an expanding transcript or internal revision map. A Scouting acknowledgement records observation evidence; it never completes escape. Meaningful public fictional discoveries/relationships remain in existing conversation/knowledge systems.

For Blood Mist, the small source-specific safeguard accepts only an explicit escape/climbing/avoidance action (including a previously saved action followed by a roll-only message), a verified current-period Move result governed by **Agility**, source verification matching the selected edition and the applicable detected/trapped condition. Success records only that character as clear; failure records that individual as trapped. Repeated attachment of the same revision does not apply it again. A legal Push/new verified revision of the same UUID can update the outcome once, without replaying roller consequences. All current party members' verified escapes can resolve the encounter. Original source identity, draw, first presentation/message ID and history are retained. Explicit GM adjudication remains available through existing controls.

**Saved-roll integrity:** the sheet now clears the previous active result/Attach target when staging another pool, blocks staging/history replacement during an in-flight save, and restores an explicitly inspected history result's matching pool/label. New rolls retain optional immutable canonical skill/display/character/attribute/rating/count identity alongside the existing original/final dice, gear/artifact/weapon snapshots, consequences, talent effects and revisions. Summary/composer display uses the saved character identity when available. Legacy rolls remain readable without invented backfilled snapshots. Attachment verification resolves the actual saved UUID, rejects contradictory skill labels or stale copied success/Push summaries, and sends verified identity/results to the narrator. It never repairs a mismatch by changing labels or rolling again.

GM-private instructions/monster details are server-to-narrator context, not player API fields, public map data or Journal entries. Existing geographic provenance/redaction and source visibility remain active; private procedure bodies are omitted from public-source diagnostic projections. No source table is rerolled by chat, attachment, recovery, refresh or restart.

## Limits and source-specific handoff

This is not a new 43-encounter state machine. Blood Mist's complete published conditions guide the same narrator. The optional Move progress safeguard does **not** advance hazard rounds, inflict Insight/Empathy damage, declare Broken, drag victims, generate combat or spawn/attack with a Bloodling. These require their actual source conditions and a safely supported existing roll/GM adjudication. Unknown round/exposure or legacy temporal evidence is not guessed. A failed lookout/engulfment branch must use its source rules and establish missing state through existing adjudication; it is not silently treated as the detected-lookout branch.

Full lexical opening restarts can be detected reliably; arbitrary semantic paraphrase and every possible incorrect mechanical statement cannot be proved by a small deterministic validator. Source-first context, specific progress and existing state/provenance validation reduce that risk. No unimplemented damage, rescue or combat result is presented as an automatically applied effect. Older private geography can remain redacted under the existing privacy boundary; the narrator must not invent a substitute placement or published motive.

No live historical action is retroactively re-adjudicated. Old failed request IDs and old transcript remain historical. Installing this fix does not reinterpret the previously copied roll or mark the old detour complete. Use future ordinary conversation; do not replay the live encounter for testing.

## Read-only Windows diagnostics (no OpenAI calls)

From the existing code directory:

```bat
cd /d "C:\Users\creba\Documents\Test 2\Forbidden-Lands-9980662ef73b8f5e0658a054a083a1fe04579360\ravenland"
npm exec -- tsx scripts/inspect-saved-rolls.ts --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --roll 647824ef-5e40-4021-8844-5c5dc0ddb57b
npm exec -- tsx scripts/inspect-saved-rolls.ts --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" > "%TEMP%\Ravenland-saved-roll-audit.json"
npm run phase7:geography-diagnose -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --hex Q30 --query mist --turn 80fcccb2-e192-434a-9c3c-eea633ac2b39 > "%TEMP%\Ravenland-ongoing-encounter-audit.json"
```

The roll audit lists the last 30 records unless one UUID is selected: creation time, original/final skill, original counts/faces, attribute, recorded damage/WP/talents and the optional new identity snapshot. An absent old snapshot stays null. Use these actual records to distinguish wrong saved pool from a display issue. Keep diagnostic files private. Both commands open the existing profile read-only and neither call a provider nor migrate/reindex it.

## Windows update

Use the fixed commit ZIP from the completion message. Stop the application and close character-sheet windows. Follow the [existing stopped-backup and non-deleting staged ZIP copy instructions](phase744-encounters.md#windows-zip-update-command-prompt), retaining `.env.local`, all absolute map/image/sourcebook paths and the entire sibling sandbox. Then, in the same existing code directory:

```bat
npm ci
npm run typecheck
npm run build
npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
```

Build regenerates the versioned embedded sheet from the updated bridge; no manual HTML editing is required. Hard-refresh the main browser (Ctrl+F5) and reopen character sheets so an old tab does not keep the old bridge. No new campaign, database migration, reset, library recovery or reindex is required. Existing Q30, clock/weather, dice, sheets, WP, sourcebooks, map, Journal and old encounter receipt remain in place. Do not roll a new encounter or force a new live roll solely for acceptance.

## Verification

Passed: **297/297 Phase 7**, **608/608 general regressions**, **289/289 required original-PDF tests**, the five focused ongoing-encounter cases, typecheck and production build. These include the complete Q30/Edrus one-success sequence, full private Blood Mist/Bloodling context and distinct original procedures for four other entries; ordinary red-mist prose; exact-restart rejection and single-call recovery; repeated saved UUID; correct individual Agility/Move escape through full-party resolution; legal Push revision without repeated damage/WP; colon-containing legacy roll labels; and contradictory pasted labels.

The rendered-browser audit reproduced the old stale Lore attachment using the actual pre-fix bridge, then passed the fixed four-skill, history, character-switch and refresh checks. The ongoing Q30 HTTP/browser test passed source-private context/non-disclosure, one call per message, same-call Scouting acknowledgement, receipt replay, refresh and restart without resolving the encounter. Existing talent/Push, daily weather, exact-Q32 provenance and conversational-journey browser regressions passed.

The legacy sheet-layout harness's default custom-server development backend repeatedly reloaded in this cloud environment and did not complete. The **same full layout/resource/coin/injury/encumbrance/restart test passed** with `IS_WEBPACK_TEST=1 npm run test:sheet-layout`. No product runtime/configuration change was made for this harness issue. The Phase 7 skill/attachment controls passed on the normal backend. Existing geographic-diagnostics build tracing warnings remain.

All runs used disposable synthetic profiles and controlled providers, with the actual original PDFs for source checks. No native Windows acceptance, paid OpenAI request, live campaign access or historical re-adjudication is claimed. Future composition diagnostics use `narrator-owned-opening-v2`, report lifecycle and a privately computed exact-opening count even though continuation requests do not contain an opening field.

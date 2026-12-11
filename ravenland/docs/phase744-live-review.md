# Phase 7.4.4 live journey review and composition correction

## Evidence and limits

The supplied actual Table GM diagnostic confirms one persisted Blood Mist encounter, not an independent invention: campaign `0c905858-9c39-4172-8a9b-a192ae549cf4`, encounter `encounter:05c66f2fc308aac8bde94237fb058977`, trigger `hike:2e769236-f253-4878-9ec8-43744f1000ab`, journey receipt `10ecf8fa-b4dd-432c-870c-408e4b7de9c5`, Q30/Dark Forest/Dankwood, D66 42 [4,2], original entry 1, status presented. Its saved source, dice, message ID, clock and history are not edited by this patch. No live Windows profile is accessible in this cloud workspace. The original failed provider draft and full validation trace were not attached. No paid requests were made.

## A. Attribution rejection

The unchanged source validator rejects unsupported earlier-NPC claims. The old presentation recovery was deliberately restricted to read-only provenance questions: `questionIntent`, `noActionRequest` and a single geographic subject. The exact travel declaration fails those eligibility gates; a rejected provider response therefore surfaced as a service error even though `prepareJourney` had already saved the pending declaration. This is a presentation-recovery gap, not proof the player declared a false clue.

A northbound henge clue supports that clue only; it does not verify a precise route, a mapped creek or testimony about either. A reconstructed original Elda utterance about a henge supports a henge query but not a creek query. The exact live provider claim cannot be determined from the error message or player declaration alone. Historical code saves the rejected response hash/reason and optional claim metadata, not the full failed provider prose. Do not reconstruct an imaginary quote from that hash or from a later AI account.

The new narrow recovery requires an actual saved waiting journey, a recognized travel declaration, an attribution-specific validation failure, no attached rolls, no committed movement/time/world transition and no unpresented encounter. It returns only a state-grounded acknowledgement that the declaration remains pending and the route attribution remains unverified. It never repeats the rejected claim, constructs NPC testimony or runs a second model call. Original errors, rejected receipt status, validation and diagnostics remain available to the Table GM; only the player-facing response recovers. Replay returns the same saved acknowledgement. Other provider failures and committed-journey failures retain their existing error/pending-narration behavior.

The exact phrase “Rose as Look out” was also absent from the existing explicit role parser. The narrow watcher synonym now preserves that declared role, without inferring a new action, changing ownership or adding a workflow. This is not claimed as the cause of the live service error.

## B. One owner for the opening

At `a321bb2`, `encounterNarration` used `reply.text.includes(context.opening)`. If false, it prepended the entire original public opening. A narrator reproducing that opening with paragraph breaks or changed formatting therefore received another copy at the beginning. Controlled reproduction demonstrates this exact assembly defect. The observed duplicate is consistent with it; without the saved provider draft, the precise live formatting/paraphrase variation cannot be proved.

Future responses use **narrator-owned composition**. After the existing atomic travel/time/weather/encounter transaction, one structured scene brief combines authoritative clock/geography/weather, travel intent/results, attached-roll evidence, source occurrence and selection period, public opening, pacing and bounded connections. The existing narrator is called once. Travel notices remain receipts, not additional passages to concatenate.

The narrator must integrate the complete original opening once, with arrival narration placed naturally around it. The server never prepends/appends an opening. Validation counts normalized original wording (formatting, capitalization and punctuation may vary), rejects zero/multiple copies and obvious repeated opening anchors, and prevents restarting an already presented opening. It does not remove prose or accept a paraphrase as the original read-aloud. Source identity and original stored opening remain exact. A rejected/omitted opening stays selected for a later ordinary response; no reroll, automatic rewrite, second call or mandatory approval is introduced. Semantic duplication with entirely different wording cannot be proved reliably by deterministic checks; the prompt owns that constraint. Composition version/count/reason and the public scene brief are retained in GM diagnostics, without private source notes.

## C. Day selection versus Evening presentation

This is the existing activity-boundary convention: the hiking activity began in Day at elapsed 1. Its legitimate completed quarter placed the party in Q30 and advanced the authoritative clock to Evening at elapsed 2. The source receipt labels the *resolved activity period*, while `presentationScene` and `presentedElapsed` label the actual committed scene clock. Both persist intentionally. In code, movement/time/weather, encounter selection and journey receipt commit together before narration; this does not mean the encounter was physically drawn before that transaction committed.

The scene brief now explicitly labels the historical activity period and its weather separately from the authoritative current clock/weather. Arrival narration must use Evening; it must not silently rewind to Day or spend another quarter. The supplied legacy Clear weather is unchanged across this particular boundary. Historical receipts/messages/Journal are not rewritten, and Daily Chronicle implementation is not changed by this patch. A later Journal consumer must use actual message/presentation timestamps for when narration occurred, while retaining activity-period provenance where useful; the two fields must not be flattened into one timestamp.

## D. Repeatability review

The current single-use default for most entries is conservative and too coarse to represent all recurring wilderness phenomena. Blood Mist is described by the original source as a pocket of living mist; another pocket need not be the same named NPC or one-time incident. It is a reasonable **repeatable house-rule category**, subject to the existing four-elapsed-quarter repetition gap and bounded replacements. Named people, fixed plots, deaths and concluded agreements need individual continuity; they must not reset through reclassification. There is no printed blanket “all 43 are once per campaign” rule.

This narrow correction **does not change the live policy or retroactively reclassify its Blood Mist receipt**. If the Table GM chooses the reviewed future policy, use the existing optional Encounter pacing controls to add `1` to Repeatable while retaining `26` and existing recurring entries. That is an explicit audited house-rule adjustment, not a migration or reroll. Broader per-entry categorization remains a separate review; no unverified full-table classification is shipped here.

## Read-only Windows diagnostics (no AI call)

Run from the existing application code directory. Keep the generated report private because it contains Table GM records:

```bat
npm run phase7:geography-diagnose -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --hex Q30 --query henge --npc Elda --turn 2e769236-f253-4878-9ec8-43744f1000ab > "%TEMP%\Ravenland-744-travel-attribution.json"
```

Inspect `selectedTurn.geographicValidation.reason`, `metadataClaims`, saved `sourceProjection` and original NPC speech evidence. A verified henge statement does not verify any additional feature/route. If metadata is null and the original rejected prose was not retained, the exact old provider wording remains unavailable. This diagnostic reads the profile; it does not advance time, call OpenAI, alter discoveries or replay the encounter.

## Installation and acceptance

Use the fixed commit ZIP linked in the completion report. Follow the stopped-backup and non-deleting source-copy instructions in [the Phase 7.4.4 report](phase744-encounters.md#windows-zip-update-command-prompt), retaining `.env.local`, all absolute paths and the entire existing sandbox. Then `npm ci`, `npm run typecheck`, `npm run build`, and restart using the same `npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"` launcher. This patch adds no migration, reset, reindex or campaign creation. Never replay the existing Blood Mist event for acceptance.

Controlled reconstruction covers the exact declaration and Q32 → Q30, Survival 1, Scouting 2, Dark Forest/Dankwood, D66 42/entry 1, Day → Evening boundary, one opening after arrival, stable receipts/replay and preservation of dice/characters/weather/Journal. It does not use the live rolls or campaign. Live integration is **not declared fully accepted** without the unavailable original trace and subsequent ordinary-use verification; no paid reproduction is required or requested.

## Changed files

- `src/server/gameplay/encounters/presentation.ts`: replace automatic prefixing with validation-only, narrator-owned opening composition; presentation checks use the same normalized count.
- `src/server/gameplay/encounters/context.ts`: label activity-period provenance and the composition contract.
- `src/server/gameplay/shared-play.ts`: compact scene brief, narrow pending-journey recovery and safe composition diagnostics.
- `src/server/gameplay/shared-provider.ts`: single-owner, single-scene narrator instructions.
- `src/server/gameplay/conversational-journey.ts`: recognize the exact explicit watcher phrasing.
- `src/server/geography/diagnostics.ts`: expose existing journey receipt/transition plus new composition diagnostics to the Table GM.
- `tests/encounter-live-review.integration.ts`, controlled encounter fixtures and `package.json`: reconstructed live scenario, failure/duplicate validation and regression integration. No database migration or live-data repair script.

Previously failed request IDs remain historical receipts; installing this patch does not retroactively replace their saved service errors. Existing duplicated transcript prose also remains unchanged. Do not resubmit either historical request or the already presented encounter to test the update; the correction applies to future ordinary conversation and new accepted narration.

## Verification results

Passed: **292/292 Phase 7**, **608/608 general regressions**, **289/289 required actual-original-PDF tests**, typecheck and production build. The three live-review reconstructions and all 19 existing encounter cases passed; the final compact-brief/formatting assertions and positive supported-Elda-clue assertion also passed in focused reruns. Controlled encounter desktop/mobile HTTP acceptance, exact-Q32 geographic-recovery browser and conversational-journey browser passed. Two encounter-browser messages made two provider calls; replay, refresh and restart made no additional calls. Build retains the existing three geographic-diagnostic dynamic-filesystem tracing warnings. These results involve disposable local profiles, original uploaded books and controlled providers; no Windows campaign access, paid OpenAI request or historical repair occurred.

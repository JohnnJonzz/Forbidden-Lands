# Phase 7.4.4 — Acceptance corrections

## Audit and root cause

The implementation and existing tests were inspected before modification, and the findings/proposed correction were reported before editing. This was a code audit and disposable reconstruction, not inspection or modification of the live Windows campaign.

The shared conversation retrieved rules from the message and one selected actor. Its party projection included talent names but no explicit known/unknown/Broken readiness, and no combined ongoing requirement projection. The encounter prompt also invited players to choose an approach after an approach had already been declared. Existing post-roll talent handling did not include Adaptive, which is a pre-roll expenditure. The existing escape adapter recognized literal Agility/Move cards and escape verbs; a valid Survival substitution could neither acquire a paid binding nor satisfy that check. Existing saved-roll Push processing was already idempotent and has been retained.

The correction adds a general action-resolution context and optional, narrowly validated rulings on the existing encounter record. No new table, controller, queue, form, model call or campaign adoption is introduced. Published encounter-specific requirements remain in the existing source adapter, not in the general narrator.

## Behavior and source grounding

The context combines the actual declaration, all party members' current attributes/unknown values, relevant conditions, talents, equipment, escaped/trapped membership, processed rolls and ongoing source requirements. Explicit declarations lead to prerequisites and outstanding mechanics rather than a request to confirm the same action. Missing ability/source evidence prompts a specific handoff instead of assuming a healthy character.

Original fifth-printing Handbook evidence is supplied for Human Adaptive (printed page 63), helping (49), gear (50) and attribute-specific Broken restrictions (107). Adaptive costs **one WP before the roll**, requires an owned Human talent and a justified alternate skill, and retains GM adjudication. A question alone does not authorize payment. The source-backed accepted ruling spends WP atomically, with authorization and an existing audit record. A pending matching ruling is reused without charging again. A later new use after the bound roll requires its own payment.

Published helping is +1 Skill Die per capable, declared helper, maximum three distinct helpers. A situational rope bonus is identified as a GM ruling; it is not presented as a universal printed rope bonus or an invented Gear rating. Named helpers and equipment are checked against the current sheet. The accepted adjustment is explained through the existing conversation; players use the existing pool-adjustment controls. The change does not silently rebuild their selected pool.

Broken restrictions differ by depleted attribute. The automatic paid-ruling/roll-request path conservatively hands off unknown or Broken actors to the applicable source adjudication. It does not assert that every Broken condition universally prohibits every action. In particular, creative rescue remains possible; the narrator receives the source's Broken/rescue branch and must not request an unsupported roll from the trapped character.

For the Blood Mist regression, the source adapter exposes the individual Move escape procedure and recurring Insight requirement for trapped characters in each established round. The context distinguishes those obligations from automatic effects: a chat message does not establish another round, inflict Empathy damage or advance the Quarter Day. This patch does not add an automated hazard-round engine or auto-resolve unsupported rescue/damage transitions.

A new, authorized Survival/Wits roll can receive the existing encounter's paid Move substitution certificate. The original saved skill, attribute and UUID remain Survival/Wits. The source adapter accepts the certificate, not a typed talent claim. Old UUIDs cannot be retroactively converted. Previous Push attribute damage, gear damage, WP and talent effects are passed as already processed and never reapplied by conversation.

## Changed implementation

- `src/server/gameplay/action-resolution.ts`: combined context, bounded original evidence, readiness, scoped ruling validation, audited atomic pre-roll payment and saved-roll binding.
- `shared-provider.ts`, `shared-play.ts`: general conversational contract, optional reply rulings, validation and accepted-transaction integration; sourcebook paragraphs excluded from the geographic public-source projection.
- `encounters/procedure.ts`, `context.ts`, `continuity.ts`, `store.ts`: source requirement descriptors, declaration-aware instructions, verified substitution equivalence, optional receipt fields.
- `roll-engine.ts`, `chat-rolls.ts`, `src/lib/dice/schema.ts`: server-owned optional substitution metadata while preserving original card identity and legacy cards.
- `tests/action-resolution.integration.ts`, `tests/fixtures/action-resolution.ts`, `tests/action-resolution-browser.cjs`, `tests/fixtures/action-resolution-runtime.mjs`, `package.json`: focused and real-browser controlled regressions.

## Windows installation and verification

Stop the server and close character-sheet windows. In the existing `ravenland` code directory, create a fresh stopped backup (use a new output folder if this name already exists):

```bat
npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-744-Acceptance" --quiesced
```

Then follow the [staged ZIP, non-deleting copy procedure](phase744-encounters.md#windows-zip-update-command-prompt). Preserve `.env.local`, existing asset/sourcebook paths and the entire sibling sandbox. Do not replace the sandbox database or rerun campaign adoption. From the existing installed `ravenland` code directory, run:

```bat
npm ci
npm run typecheck
npm run build
npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
```

Hard-refresh the browser and reopen character sheets. There is no new migration, library reindex, encounter reroll or history rewrite. The new fields are optional for existing receipts/cards. Historical Survival rolls are intentionally not retargeted or charged retrospectively.

For the next naturally occurring play declaration, inspect the accepted response: existing declared actions should proceed to actual missing prerequisites/rolls; source obligations and any GM modifier should be distinct; current Broken/unknown state must be considered. If Adaptive is validly authorized, check one WP debit and a newly created Survival card retaining its original label; repeated submission of the saved UUID must not repeat cost or Push consequences. Do not replay the live encounter or make paid calls solely to reproduce this fixture.

## Validation scope

All test campaigns are disposable synthetic reconstructions using Grogahx, Edrus, Elyanna and Rose. Provider tests are controlled fixtures, including real HTTP/browser requests; they do not demonstrate a paid model's prose quality or native Windows acceptance. Original source rules are checked against the actual private PDFs, not substituted excerpts. The live Q30 encounter, date/quarter, weather, old dice, sheets, map, Journal, library and NPC memory were not opened or changed.

Passed:

- Complete Phase 7 suite: **300/300**. The fourth focused safety case was added after that run began; the final focused suite passed **4/4**, including pending-payment reuse, helper capability, assistance limits and accepted-transaction rollback.
- `RAVENLAND_REAL_SOURCEBOOK_DIR=/tmp/ravenland-private-sourcebooks npm run test:retrieval-check`: **608/608** general regressions and **289/289** required original-PDF tests, with no skipped tests.
- Seven browser suites: action resolution, encounter continuity, roll integrity, roll talents, daily weather, geographic provenance (exact Q32 recovery), and conversational journey.
- Typecheck and final production build. Existing geographic-diagnostics tracing warnings remain; there were no build errors.

The new browser case drives the actual conversation and embedded character-sheet controls: accepted rope/Adaptive declaration, one WP debit, Survival/Wits roll, server-owned Move binding, original skill/UUID display, attaching the actual result, escape progress, receipt replay, refresh and restart. Its two provider responses are controlled, with **zero paid calls**. Prior failed pushed rolls, original encounter source/dice/message identity, current Quarter Day and weather remain unchanged. This is controlled acceptance; native Windows/live-provider acceptance is not claimed.

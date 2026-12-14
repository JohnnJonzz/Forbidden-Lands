# Phase 7.4.4b — Context budget and narration continuity

## Audit before modification

The request, current code, existing tests and original fifth-printing PDFs were inspected first. The audit findings and minimum proposed correction were reported before editing application code. Only disposable profiles were used. The Windows campaign and saved payloads for `41f0b03e-9c9a-486a-bf42-bdb92e11eacc`, `9f559d2f-5db2-48f2-b14b-d36a8b34909b` and `e5fbd0ec-f41a-42fb-bdb3-fafcfb9d9b46` are not accessible here; this report does not claim examination of those live receipts.

A disposable Q30 reconstruction produced the exact existing pre-provider `context_limit` error at **117,539 context bytes**. A preceding smaller scene succeeded. The assembly probe immediately before inserting that failed turn measured these sections (processing-batch insertion, retrieval and the added scene brief mean this probe is not a partition of the final failed payload):

| Section | Bytes |
| --- | ---: |
| Last four batch responses, duplicating prior conversation | 29,285 |
| Action-resolution context, including duplicated party equipment | 25,567 |
| Party records | 21,118 |
| Conversation window | 16,173 |
| Encounter context | 9,853 |
| Saved-roll history | 1,778 |
| Geographic map context | 1,787 |
| Verified mechanics and chronology | 1,316 |

The old system instructions for this mode were **17,533 bytes**, excluded entirely from the old context-only limit. The new instructions are **18,581 bytes** for the same flags. Actual sizes vary with mode/conditional instructions; diagnostics measure each request rather than assuming these constants.

Verified cause: the pipeline applied local count/string windows but no combined byte budget. Batch text repeated the conversation; saved rolls appeared in history, attachments and action projections; equipment appeared in party and action actors; the scene brief repeated encounter progress, connections, declaration, rulings and requirements. Source retrieval had its own bounded selection but was added after those other independently bounded sections. The limit checked only `JSON.stringify(context)`, excluding system instructions and request JSON escaping/envelope.

An identical new message does not mean an identical state snapshot: inserting a turn changes the last-four batch and recent-message windows, including short application errors replacing long responses. Retrieval also has different branches for rules requests and ordinary search, and accepted turns can add memories/rulings. These are verified conditional code paths, not proof of which one caused each unavailable Windows retry to differ. A fixed assembled snapshot now budgets deterministically; evolving conversations can still have different, bounded sizes.

Narration had independent gaps: the model received escape membership from before its attached rolls, while the validator computed the verified projection later; the active context discarded a resolved encounter's outcome; `waits`, `hides`, `observes` and `travels` were missing from declaration classification. The prose guard recognized only limited group-escape wording and did not check equipment wear against recorded state. Those findings explain the code's opportunities for ambiguity; the original live provider drafts were not inspected.

## Correction

`context-budget.ts` is a provider-only projection, not a new context store or narrator. The **96 KiB limit remains**, now checked against the complete serialized provider body, including instructions and JSON escaping. The original context-only safety check also remains. No limit is disabled or raised.

The projection removes duplicate UI batch text, reduces historical dice to recorded identity/outcome/effect summaries without reinterpreting faces, and gives duplicated scene fields canonical references. Full current attachments and their certificates remain intact. Action talents beyond the UI window move to the canonical party list; equipment is removed from action actors only when the party already contains the same records. Readiness, original rules, source procedure, current obligations, accepted rulings, chronological state and the exact current player declaration are retained.

If necessary, whole older optional memory/Journal entries and background/illustrations are omitted, then older conversation messages. Recent conversation is preferred over older background; the final recent messages yield only when essential evidence consumes the budget. No rule paragraph, required check, character state, current attachment or authorization is sliced to fit. If essentials still cannot fit, the response names the largest contributing component and byte values, with **no provider call**. It does not substitute partial rules or canned narration.

Existing provider diagnostics now contain before/after section byte counts, omitted-section names, system/body sizes and nested sourcebook/action-rule/ruling/requirement/attachment sizes. These counts overlap where explicitly nested; they are measurements, not private source text. No secrets, full character records or book bodies are added to diagnostic logs. Diagnostics use the existing receipt; there is no migration.

The source adapter supplies the pre-acceptance **verified projected outcome** for attached results. A recorded, funded Adaptive certificate can satisfy its intended requirement; typed claims and old unbound Survival UUIDs cannot. A scoped, current accepted Move/rope ruling also supplies the action link, rather than requiring the player to repeat an escape verb. Unrelated Marksmanship does not satisfy Move. Revisions, consumed UUIDs, source hashes, dates and quarter checks remain in force.

Escape projection is exposed only for a source procedure that declares an escape requirement; other encounters retain their own procedures. After resolution, the same-hex recorded outcome remains available for factual answers. Party escape does **not** establish that an environmental hazard disappeared, and it does not retroactively mark unrecorded recurring checks passed. Currently trapped membership determines current exposure obligations; no extra round, damage, rescue, weather change or time passage is inferred.

The existing narrator contract now requests atmospheric introductions, concise interpretations, explicit grounded outcomes, and new decisions only when genuinely needed. Waiting/hiding/observation/travel declarations are recognized without a second confirmation. A missing duration, recorded event or source adjudication must be identified specifically; this patch does not invent an automatic waiting/round engine. Existing validation additionally rejects common unsupported group-safety claims and wear on a named, undamaged inventory item when the submitted rolls record no gear damage. It accepts truthful partial/negative descriptions. The existing clock guard also checks explicit stationary quarter changes and uncommitted elapsed-hour claims. These are targeted prose checks plus a grounded prompt, not a claim to understand every possible English paraphrase.

## Changed files

- `src/server/gameplay/context-budget.ts`: deterministic budgeting and component errors.
- `shared-provider.ts`: extracted unchanged existing instruction construction plus the narration amendment, full-envelope budgeting, safe byte diagnostics.
- `shared-play.ts`: passes actual input/attachments to encounter context.
- `action-resolution.ts`: projected obligation membership and declaration verbs.
- `encounters/context.ts`, `continuity.ts`, `presentation.ts`: source-scoped projected/resolved outcomes, verified action links and targeted narration checks.
- `journey-narration-guard.ts`: explicit stationary clock consistency.
- `tests/context-budget.integration.ts`, `tests/context-budget-browser.cjs`, `tests/fixtures/context-budget-runtime.mjs`, `package.json`: regression commands and disposable controlled scenarios.

## Windows update

Stop the application and close sheet windows. In the existing installed `ravenland` directory, take a stopped backup using a fresh output folder:

```bat
npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-744b" --quiesced
```

Download the pinned commit ZIP from the completion message. Use the [existing staged ZIP and non-deleting copy procedure](phase744-encounters.md#windows-zip-update-command-prompt). Keep `.env.local`, all original sourcebook/image/map paths and the entire sibling sandbox. Then run in the same installed code directory:

```bat
npm ci
npm run typecheck
npm run build
npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
```

Hard-refresh (Ctrl+F5) and reopen sheet windows. No database adoption, library recovery, reindex, new campaign, encounter replay or historical backfill is needed. Do not replace the sandbox database. Old error receipts remain historical and idempotent; they are not erased to force a paid retry. Naturally occurring new turns use the new budget. Existing unbound rolls are not retrospectively charged or converted into Adaptive authorizations.

For Table GM verification, inspect the new turn's existing provider diagnostics: `requestBudget` reports actual before/after sections and outgoing body bytes. If essential evidence is too large, inspect the named component and values rather than repeating paid requests. No forced live encounter replay or paid reproduction is requested.

## Validation

Passed:

- Full Phase 7 suite: **305/305**. The fifth focused clock case was added after that run began; the final focused suite passed **5/5**, including deterministic/full-envelope budgeting, oversized essentials, the complete mixed-roll scenario, truthful partial narration, non-damaging gear banes and stationary clock consistency.
- `RAVENLAND_REAL_SOURCEBOOK_DIR=/tmp/ravenland-private-sourcebooks npm run test:retrieval-check`: **608/608** general regressions and **289/289** required actual-PDF tests, with no skipped tests.
- Seven browser suites: context budget, encounter continuity, roll integrity, roll talents, daily weather, exact-Q32 geographic provenance recovery, and conversational journey.
- Final typecheck and production build. Existing geographic-diagnostics tracing warnings remain; no build errors.

The new browser fixture seeds synthetic old descriptions and a large inventory, then drives the real conversation and embedded sheet controls. It verifies an oversized pre-budget context, five intercepted HTTP/provider requests within 96 KiB, the paid Survival/Move certificate, two consecutive identical factual questions, a waiting declaration, replay without another provider request, refresh and server restart. Old Push results, character values except the explicitly authorized single WP cost, encounter source/dice/message identity, date/quarter and weather remain unchanged. The full mixed-roll integration scenario independently verifies complete escape by Rose and Edrus while the unrelated Marksmanship result has no escape effect, followed by waiting and factual recall after resolution.

These provider responses are controlled fixtures, not genuinely generated paid-provider narration. There were **zero paid OpenAI calls**. All provider acceptance here is controlled, using disposable reconstructed campaigns and the actual private original PDFs. No live Windows or paid-provider acceptance is claimed. No live campaign was accessed or modified; published mechanics, old receipts, sourcebook indexes, character sheets, weather, journey history and encounter identities are preserved.

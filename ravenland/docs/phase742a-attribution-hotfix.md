# Phase 7.4.2a attribution hotfix — investigation

Read-only investigation started against `805a794` on `feature/phase-7-narrative-gm`. No Windows disk, live Windows server connection, actual failing request export or campaign-master spreadsheet is available in this cloud workspace. Cloud test/backup profiles are not the user's current Windows campaign. Windows installation, map contents, Elda speech and contaminated records therefore remain unverified until the supplied read-only diagnostic is run there.

## Confirmed shipped-code defect, before changes

A disposable controlled test submitted the exact reported wording through both `geographicDisclosureConflict` and the normal `sharedConverse` path without optional claims. Both accepted it at `805a794`; the original run is recorded locally as `phase742a-hotfix-before.log`. This reproduces the **code gap**, not the actual Windows request/context.

- Map prose matching recognized a finite list immediately following “map” (`shows/confirms/records/...`) but not “explicitly includes”.
- NPC prose matching recognized selected speech verbs but not possessive account/reference assertions (“references in Elda's account”).
- Sentence splitting lost antecedents across ellipses and source assertions using “it”. A whole-clause uncertainty/negation skip could also suppress an unrelated affirmative assertion.
- Optional `geographyClaims` are checked only when supplied. They are not guaranteed to exist in ordinary narration. Their absence must not disable prose checks.
- NPC source extraction accepted quoted `Elda said ...` even when embedded in retrospective narrator text such as “You recall Elda said ...”. That is a separate historical-assertion bootstrap risk.
- The existing packet saved input, rendered text, provider diagnostics and capture results, but not the exact redacted geographic model context or parsed geographic claims. The exact original model context/metadata cannot be recovered reliably from that old packet. Rebuilding a snapshot from today's state is not evidence of what the old request received.

The checked-in live conversation path does call the geographic validator for simplified profiles before accepted chat/knowledge/image capture. Whether the Windows installation actually ran that version/path is not established by this inspection.

## Correction

The existing pre-capture validator now checks prose regardless of whether optional `geographyClaims` exists. It recognizes adverb-qualified map assertions, possessive NPC accounts, inherited feature subjects/pronouns, and claims that campaign/journey records independently verify a feature. Negation is scoped to the source assertion rather than letting “not newly invented” suppress a later affirmative map assertion. Map support must come from an appropriate actual geographic field; a road named “Creek Road” is not waterway evidence. NPC support must come from an actual original saved speech event; retrospective narrator framing is excluded. Old AI memories and copied Journal entries cannot supply either proof.

Small-creek fiction, a genuine mapped creek, genuine original NPC speech, mapped terrain and truthful “described during narration, map/NPC support unverified” explanations remain allowed. Nothing erases the old creek or its conversation. All existing authoritative map, discovery, journey, talent, WP and clock adapters remain unchanged.

Future conversation receipts store a small geographic validation audit in the existing `phase7_shared_batches.packet_json`: validator version, enabled/invoked flags, verdict, validated claim metadata (or its absence), response hash, whole-context hash, and a saved projection of the exact post-redaction public geographic inputs. That projection includes the map snapshot, public memories, Journal, conversation, current public summary, journey context and public entities/location records. Private NPC/foundation context and sourcebook passages are deliberately omitted and listed as omitted. It is not advertised as a complete provider-request archive. No source projection is added to model input or public chat and no extra model call is made.

`geographic-attribution-v2` is the loaded validator marker. An existing turn without this audit has **unknown** original context and claim-metadata presence; today's reconstruction is separately labeled and is not substituted for the historical request. If validation was never invoked (configuration/schema/journey error or non-simplified mode), `metadataClaims: null` does not prove metadata was absent.

## What is and is not established for the live failure

| Question | Finding / Windows evidence needed |
| --- | --- |
| Installed and running code | Cloud checkout was `805a794`. Windows is unverified. Disk fingerprints identify the examined code folder; the endpoint reports its loaded version, PID and working folder. The actual turn audit proves callback invocation. |
| Actual Q32 waterway support | Windows database not accessed. `map.records`/`map.edges` report actual stored radius-two geography, including waterways/routes/terrain and labels. They do not assume the spreadsheet was imported correctly. |
| Actual Elda speech | Windows not accessed. `originalNpcSpeech` reports recognized original saved utterances with message IDs. Raw matching chat is included for review; an empty recognized list is not proof that no unsupported dialogue format ever existed. |
| Older contaminated memory/Journal | Windows not accessed. `historicalRecords` supplies public matches with their existing provenance and sources. “Approved” or manually copied text is not independent map/NPC proof. No records are edited. |
| Exact model evidence | Old code did not save it in the shared receipt. The report says `NOT RECORDED` when absent. Future audits preserve the public geographic projection actually prepared for `runSharedGM`, with hashes and omissions; provider diagnostics distinguish attempted/succeeded calls. |
| Optional claims versus free prose | Original Windows metadata unknown until an existing external request log or saved audit is examined. The controlled reproduction used no optional claims. New audits distinguish parsed claims from prose-only answers when `invoked: true`. |
| Why validation missed the supplied wording | Confirmed checked-in regex/antecedent coverage gap, independently of Windows data. Optional metadata cannot cover assertions that exist only in prose. |
| Historical assertion versus verified evidence | Separate map lookups/original speech evidence are now required; matching an old AI summary, copied Journal or retrospective quoted recollection is insufficient. |

This is a confirmed code defect with controlled regression coverage, **not a claim to have reproduced the actual Windows installation, database or original provider request**. Exact live diagnosis still requires the private report below.

## Read-only Windows diagnosis — do this before changing the saved story

Download/extract the hotfix ZIP into a separate code folder named `Ravenland-742a-Hotfix`, containing `ravenland` directly. Keep the existing application folder and sandbox intact. The examples assume the old code folder from the prior update was `Ravenland-742a`; substitute the actual old code folder if different.

In **Command Prompt**, install dependencies for the separate diagnostic/hotfix code:

```bat
cd /d "C:\Users\creba\Documents\Test 2\Ravenland-742a-Hotfix\ravenland"
node --version
npm ci
```

Use Node.js 24 or newer. The diagnostic needs no OpenAI credentials and makes no API call. It opens the existing profile database with SQLite `readOnly` and `query_only`, uses a consistent read transaction, and does not run migrations, recovery, reindex, adoption, backup or reset. It can run while the application is open; avoid playing additional turns until the report is saved so the selected latest turn is easy to identify.

```bat
npm run --silent phase7:geography-diagnose -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --code-directory "C:\Users\creba\Documents\Test 2\Ravenland-742a\ravenland" --hex Q32 --query creek --npc Elda --turn last > "C:\Users\creba\Documents\Test 2\Ravenland-Geography-Diagnostic.json"
```

The JSON output is outside the sandbox. It contains campaign story and Table GM map information; share it privately, not in a public GitHub issue. It contains no environment/API-key dump or sourcebook passages generated by this tool.

Check `campaign.name/id/hex/date/quarter` to ensure the intended profile is being inspected. `code.directory` is the examined old code folder, not necessarily the running process. `code.diskMatchesOriginal742a805a794: true` means all three inspected files match that release byte-for-byte. `false` is not proof that the hotfix runs: local edits/line endings or a different folder can also change hashes.

`selectedTurn` defaults to the latest matching input/reply/audited subject. If it is not the failing answer, choose its ID from `recentMatchingTurns` and rerun with `--turn THE-EXACT-UUID` in place of `--turn last`. The report includes the full selected saved reply. An old turn without `geographicValidation` remains explicitly unknown for original request context and claim metadata. Do not reinterpret the `currentStateEvidence` reconstruction as that old request.

## Install the minimal hotfix and verify the running path

1. Stop the old server with **Ctrl+C**. In its existing working `ravenland` code folder, take a stopped backup outside the sandbox:

   ```bat
   npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-742a-Hotfix" --quiesced
   ```

   Use an unused output folder if necessary. This is an ordinary update backup, not a request to repair the library.
2. Preserve/copy the existing private `.env.local` into the new code folder if used, including absolute asset paths. Do not replace any profile database, map, image or PDF with files from the ZIP.
3. From the new code folder, launch the **same** profile:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Ravenland-742a-Hotfix\ravenland"
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

   No migration/adoption/import/reindex/clean-campaign command is needed. If using a production build instead, rebuild the new source before starting it; an old `.next` build is not proof of updated source execution.
4. Refresh using **Ctrl+F5**. In the authenticated Table GM browser, use the same app origin and open:

   ```text
   /api/gameplay/geographic-diagnostics?campaignId=YOUR-CAMPAIGN-UUID&hex=Q32&query=creek&npc=Elda&turn=last
   ```

   Replace the UUID with `campaign.id` from the JSON report. This GET opens a separate read-only connection, performs no AI call, and is denied to ordinary players. Require `runtime.loadedValidatorVersion` to equal **`geographic-attribution-v2`**, and check `runtime.codeDirectory`/`runtime.profile`. A 404, old response shape or absent version is not verification; check which server/port/code folder is actually running. A 403 means actual Table GM authorization is missing; use the offline CLI rather than weakening authentication.
5. Ask one ordinary provenance question in conversation. This is the existing one-provider-call flow, not an extra diagnostic/model pipeline. Then reload the diagnostic or run the CLI from the new code folder against the same profile. The selected new turn must show `geographicValidation.version = geographic-attribution-v2`, `enabled: true` and `invoked: true`. Inspect its captured public source projection, claim metadata and verdict. `providerDiagnostics` identifies success/failure and request ID. If `enabled` is false, report that profile-mode mismatch; do not reset or toggle the campaign automatically.
6. Verify a truthful distinction: the creek may have been described as GM-created fiction without an official map record or verified Elda statement. Preserve supported Dark Forest terrain independently. Unsupported affirmative map/NPC claims must be rejected visibly; they must not create memories, Journal entries or discoveries. Check map/clock/WP/dice remain unchanged from asking the question.

## Changed files and validation

The behavior correction is confined to `geography/features.ts`, its existing `geography/context.ts` entrypoint, and `gameplay/shared-play.ts` (request-subject hints and the existing-receipt audit). Separate read-only diagnostics are in `geography/diagnostics.ts`, `scripts/geography-diagnose.ts` and the GM-only `api/gameplay/geographic-diagnostics/route.ts`. Package scripts, focused regression tests and the existing controlled browser fixture/test support those changes. No gameplay UI, map storage, character, sourcebook, weather, encounter or talent controller was changed.

Verified results: **256 Phase 7 tests, 608 general tests, 289 actual private fifth-printing PDF tests, and all 5 focused hotfix tests passed**. The controlled geographic-provenance browser (including the diagnostic endpoint), saved-roll talent browser and conversational-journey browser all passed. Production build and typecheck passed. The focused checks were rerun after the final source-field/uncertainty changes; no live Windows or paid OpenAI test was performed. The exact reported wording is exercised without optional metadata, with synthetic contaminated AI memory/Journal/history; the real conversation callback rejects it once. Correct narration attribution, uncertainty, genuine map/utterance support and ordinary creek fiction are accepted. Other tests check pronouns, possessive accounts, a misleading “Creek Road”, immutable campaign state, retry idempotency, original-speech filtering, read-only CLI operation and explicit unknown legacy context. The browser covers the exact reported wording, source audit, runtime marker, GM-only access, refresh/restart, one canonical feature/Journal and one call per message.

The prose validator covers explicit source assertions rather than proving every possible semantic paraphrase. Structured references still require real source support. No live Windows or live OpenAI acceptance is claimed; all development provider responses were controlled fixtures and no paid provider call was made.


Exact changed paths (relative to `ravenland/`):

- `src/server/geography/features.ts`
- `src/server/geography/context.ts`
- `src/server/gameplay/shared-play.ts`
- `src/server/geography/diagnostics.ts`
- `src/app/api/gameplay/geographic-diagnostics/route.ts`
- `scripts/geography-diagnose.ts`
- `package.json`
- `tests/geographic-live-attribution.integration.ts`
- `tests/geographic-provenance-browser.cjs`
- `tests/fixtures/geographic-provenance-runtime.mjs`
- `docs/phase742a-attribution-hotfix.md`

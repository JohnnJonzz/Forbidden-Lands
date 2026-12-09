# Phase 7.4.2a — Geographic clarification recovery

The v2 validator correctly rejected unsupported attribution. `runSharedGM` returned a validation error with no accepted reply; `sharedConverse` saved that as an application service-error message and returned `providerError`. The conversation UI displays any such error instead of a normal reply. There was no evidence-grounded presentation recovery. The validator itself has not been weakened.

The change adds a text-only application explanation for a narrowly recognized geographic-source question after a source-attribution rejection. It uses the public source audit already prepared for that same provider request. Map references must pass the existing actual-record support check. NPC support comes only from the audit's original-speech evidence; previous narration is labeled only as narration. Missing evidence is explicitly unverified. The explanation is checked through the existing geographic validator before being used. Ambiguous subjects, action requests, privacy violations, invalid feature metadata, unrelated validation failures and provider failures retain their errors.

No second provider call occurs. The rejected reply stays null: its rolls, knowledge, Journal proposal and visual metadata cannot enter the accepted-reply capture path. The safe explanation is saved as an application-authored conversation message, which is excluded from future original-NPC/narration evidence. Receipt replay returns the same explanation. The batch retains `provider_error`, the original `providerError`, failed provider diagnostics and the rejected `geographicValidation` verdict; `presentationRecovery` separately records the displayed explanation and supporting references. The existing GM-only read-only diagnostic exposes both. No schema, prompt, gameplay controller, map, sourcebook, character sheet or memory architecture changes are required.

For the controlled Q32 scenario, the player receives:

> I cannot verify the creek in the available map records. I cannot verify earlier NPC testimony about the creek from original saved dialogue. The creek does appear in earlier GM narration. That confirms only that it was described. It does not establish a discovery.

The exact previously reported provider response remains rejected. This verifies the correction against disposable controlled fixtures, not the private Windows records or a live paid provider.

## Windows ZIP update

1. Stop the running application with **Ctrl+C**. Keep the existing sandbox profile and assets in place. From the installed `ravenland` code folder, take the normal stopped backup:

   ```bat
   npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-742a-Recovery" --quiesced
   ```

   Choose an unused output folder if that backup already exists.
2. Download this release's commit ZIP. Extract its code into a separate `Ravenland-742a-Recovery` folder so that it contains the `ravenland` subfolder. Preserve/copy your private `.env.local` if used; keep its existing absolute PDF, map and image paths. Do not copy a database over the existing profile.
3. Using Node 24, open Command Prompt and run:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Ravenland-742a-Recovery\ravenland"
   npm ci
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

   No adoption, migration, reset, import or reindex command is needed. If using a production server, run `npm run build` from the new code before launching it with your existing profile settings.
4. Refresh the existing campaign with **Ctrl+F5**. Ask a new question such as: “Was the creek east of Q32 mapped, from Elda, or introduced during narration?” Historical error messages are preserved. A truthful provider answer is displayed normally. If its source attribution is rejected, the narrow recovery supplies the verified explanation; absent records remain unverified.
5. In the authenticated Table GM browser, inspect the same origin's endpoint:

   ```text
   /api/gameplay/geographic-diagnostics?campaignId=YOUR-CAMPAIGN-UUID&hex=Q32&query=creek&npc=Elda&turn=last
   ```

   Confirm the new code directory and `geographic-attribution-v2`. For a recovered turn, `selectedTurn.geographicValidation.result` remains `rejected`, `providerError` retains the source-attribution error, and `presentationRecovery` contains the separate safe explanation. Provider diagnostics remain failed at validation, with the original request information. Players cannot access this endpoint. A provider reply that was already truthful need not trigger recovery. Do not deliberately request false claims or add extra paid calls just to trigger the error.
6. Confirm the response distinguishes records from narration, no party position/time/resources/discoveries change, and the explanation survives refresh/restart. Keep old conversation, Journal and map records intact.

## Changed files

Paths relative to `ravenland/`:

- `src/server/geography/clarification.ts`: guarded evidence-only text construction.
- `src/server/geography/features.ts`: expose existing map support and separate source-attribution validation from other safeguards.
- `src/server/gameplay/shared-play.ts`: save/display the separate explanation and replay it without accepting the rejected reply.
- `src/server/geography/diagnostics.ts`: retain original error and recovery visibility for the GM.
- `tests/geographic-live-attribution.integration.ts`, `tests/geographic-provenance.integration.ts`: exact wording, retry, capture isolation, evidence and error boundaries.
- `tests/geographic-provenance-browser.cjs`, `tests/fixtures/geographic-provenance-runtime.mjs`: controlled browser recovery alongside unrelated-error rejection.
- This report.

## Validation

Passed: all **257 Phase 7 tests**, all **608 general tests**, all **6 focused live-attribution regression tests**, typecheck and production build. The controlled geographic-provenance browser passed six conversation turns, including the rejected exact wording with a safe player answer, the unrelated-error boundary, GM-only diagnostics, existing refresh/restart checks, desktop/mobile rendering, one canonical feature/Journal and unchanged map/clock/character state. Provider calls remained one per submitted message.

The exact Q32 fixture separately verifies rejection diagnostics, application-message labeling, retry without a second call and unchanged campaign, characters, dice, locations, discoveries, environment, journey, Journal and memory records. Boundary checks cover misleading road names, real waterways and original NPC dialogue, missing evidence, compound movement requests, ambiguous subjects, hidden-name disclosure and transport failure.

No live Windows or paid OpenAI acceptance is claimed. The actual Windows Q32 record set was not examined in this turn. PDF retrieval and model-context selection were not changed; the separate private-PDF suite was not rerun for this presentation-only correction.

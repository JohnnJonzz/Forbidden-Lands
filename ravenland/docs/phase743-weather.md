# Phase 7.4.3 — Daily weather and conversational calendar

## Preimplementation audit

Inspection at `ae5e719` confirmed:

- The active simplified `sharedConverse` skips `sharedCompletionIntent`. It calls `prepareJourney`; sleep/rest prose alone does not advance time. The Table GM's `simpleAction(advance)` and committed journey `spend` each advance the authoritative calendar and increment `calendarState.elapsedQuarters`. Both persist inside SQLite transactions through `writeStationarySession`. Ordinary conversation also uses this writer but does not advance the clock.
- The older `appendTransition` calls `establishWeather`; simplified mode never reaches that legacy completion workflow. Reconnecting only that controller would not fix the active game. Its activity gates, recovery and encounter handling must remain bypassed.
- `transitions/weather.ts` already owns weather records, current ID and manual/generated provenance. `establishWeather` advances only at Morning and reuses same-date results. `realizeWeather` stores 2D6 navigation, wind/precipitation/temperature, flower snapshot, source hash, temperature provenance, exposure notices and explicitly approved Lead/Camp house modifiers. `currentWeather` is read-only.
- `weather-hex.ts` and static `weather-hex-data.ts` implement the three flowers/eight phases, wrapping, pole blocking, continuity and daily overrides. The attached original protocol SHA-256 matches the port: `8f19663ef8c8edb264dbdba8e9e735205403c70c8d45d5cfeeb5b8e8f55e3d16`. Seasonal temperature is a house rule. Book mode is the separately reviewed Book of Beasts transcription, not verified against an original BoB. No new weather probability table is needed.
- `executeEnvironment` already implements Table GM authorization, revision checks, idempotent requests and manual cadence. Persistent manual weather disables the flower; daily/quarter overrides give way at the next authorized Morning. Activating a paused flower preserves its position/day and does not replace current weather unless explicitly requested. Its HTTP mutation was blocked in Phase 7 and its existing optional control component was absent from the simplified GM panel.
- The clean profile has only `Clear — synthetic starting weather`, with no reviewed flower state. Installation/read paths must not replace it. A new Morning can initialize a clearly labeled center seed; this does not reconstruct earlier weather or imply that the starting Clear description came from a table. Unmarked legacy/manual weather must not receive that automatic bootstrap.
- Current Scene displays `campaign.weather`. The geographic context reads `currentWeather`, calendar and season. Journey checks already refuse a nonzero weather navigation modifier they cannot safely resolve; they do not silently ignore it or apply exposure damage. Weather itself must not trigger travel, conditions, resources, encounters or Journal capture.
- Existing tests cover the complete flower navigation matrix, cached warning/temperature rolls, legacy Morning transitions, manual precedence, source-backed mechanics and calendar aliases. Phase 7 tests cover journeys, saved-roll talents, provenance and library preservation. These will be reused alongside new simplified-mode tests.

The implementation will attach weather to the common transactional clock writer, reuse the reviewed engine and existing environment controls, and add only a narrow authorized conversational passage-of-time interpretation. No installation-time campaign migration, generated encounter, activity planner or Journal redesign is required.

## Implementation and receipt identity

`gameplay/daily-weather.ts` is a transactional adapter around the existing weather service, not a second engine. `writeStationarySession` invokes it only for simplified campaigns whose authoritative elapsed-quarter counter increased. It verifies that the committed date/quarter matches that many existing `advanceQuarter` steps. Reads, refreshes, imports, installation, ordinary narration and zero-elapsed corrections do not establish weather.

Every crossed Morning is processed in date order, including a bounded bulk clock commit. The reviewed engine retains its existing date-keyed weather ID, saved daily records, flower position/day and `lastAdvancedDate`. The adapter adds one campaign/day-scoped `morning:` reference in the existing environment audit, pointing to the actual weather ID and committed elapsed quarter. Persistent manual weather can therefore cover multiple mornings without being mislabeled as a newly rolled daily result. There is no new database table or migration.

Calendar, current weather, prior weather history and flower state share the caller's SQLite transaction. Existing revision checks, GM scene leases and operation receipts remain the concurrency authority. The original weather result's navigation/warning/temperature draws and flower snapshot remain immutable. A SHA-256 counter stream with unbiased rejection sampling supplies the existing D6/D3 rolls, keyed by campaign and canonical day. It changes neither the flower tables nor the navigation probabilities. Even after a transaction rolls back, a retry for the same campaign/day uses the same draws rather than choosing a new result through a new request ID. Day IDs honor the existing calendar label/alias normalization.

There is no encounter call or character-effect call in the adapter. If the calendar/protocol is unusable, generation fails before committing the clock; the original weather and campaign remain saved. API/Table GM error handling exposes the actual failure. Conversational failures remain visible in the existing failed GM-turn receipt. If the provider fails *after* clock/weather commit, its response explicitly reports the already committed clock; existing receipts and the UI's retry identity prevent a second advance or weather roll.

## Active conversational time path

`gameplay/conversational-time.ts` recognizes explicit, whole-message Table GM instructions such as **“We sleep until morning.”**, **“We rest until morning.”**, **“We wait until morning.”**, **“Advance time to morning.”**, and **“Advance one quarter.”** A leading `GM,`/`Game Master:` is permitted. Questions, plans, quoted statements and compound travel commands are not inferred as clock authorization. Ambiguous/unrecognized wording remains conversation; this phase does not attempt unrestricted time-intent interpretation.

It uses the actual Table GM authority of the existing clock control, the current GM turn/scene lease and the existing transaction writer. It cannot finish an unresolved journey. From Day/Evening/Night it advances the appropriate existing quarters to the next Morning; an until-Morning instruction already at Morning does not infer another whole day. It never infers Sleep healing, Watch outcomes, conditions, resource use or dice results. The committed clock/weather enters the *same* normal narrator call through `timeTransition` and the geographic context. No planner, activity assignment, completion gate or second model request is added.

The existing Table GM **Advance Quarter-Day** control and committed conversational journey time use the same writer hook. The button itself makes no new AI call: Current Scene updates from the persisted result. The next normal GM response reads that result. Night travel restrictions, navigation receipts, partial journeys and talents retain their existing rules; this phase does not add night travel or a multi-day travel interface.

## Legacy bootstrap and manual precedence

Installing or opening the ongoing Q32/Day campaign preserves **Clear — synthetic starting weather** exactly. With no saved flower, the first legitimate new Morning can seed the reviewed v2.0 flower at its documented center, using the actual calendar phase and seasonal temperature house rule. The first real navigation step then establishes the new day. This seed is explicitly recorded in the existing audit, not presented as a recovered Roll20 position or proof that the earlier Clear description was table-generated. No historical weather receipt is manufactured for the starting day. Existing reviewed positions are reused, never reseeded.

Automatic numeric Lead/Camp house modifiers and Book temperature approval default to **off** for that new seed. They are not silently authorized by installation. An unmarked legacy/manual description is preserved instead of being classified as a synthetic starter. A paused existing flower also remains paused.

The existing optional weather control is reused inside **Table GM**, through the supported `/api/gameplay/weather` endpoint. It calls the same reviewed environment service and requires actual Table GM authority, reason, revision and request identity. It permits only manual weather, reviewed activation and reviewed flower adjustments. The old `/api/environment` mutation route and old activity/calendar-transition mutations remain blocked in the isolated profile. The optional component does not expose old quarter-transition review/retry buttons in simplified mode.

| Existing selection | Behavior |
| --- | --- |
| Manual daily weather | Keep actual selected wind/precipitation/temperature through ordinary conversation and the current date. Resume the enabled reviewed flower at the next Morning. If no state exists, an explicitly day-limited result can use the labeled center bootstrap then. |
| Manual quarter weather | Keep the chosen result for its quarter. At a real next-quarter commit, reuse a previously saved daily result when available; no new flower step or daily roll occurs. |
| No saved baseline before a quarter override | The existing engine cannot invent the missing earlier daily result. Its supported behavior preserves the selected conditions until the next Morning can establish a result. |
| Persistent manual weather | Pause the existing flower and retain the actual conditions across days. Its old record/period/provenance stays intact. |
| Resume a paused flower | Existing reviewed activation preserves saved position/day for the same phase. Leave immediate replacement unchecked to retain manual conditions until the next Morning. |
| Manual choice made before upcoming Morning | Current-day/quarter scope ends according to the rules above; persistent scope intentionally extends into the next day. There is no future-date scheduling field and no guessed future override scope. |
| First automatic Morning after an override | Advance the existing reviewed position once, reset only the protocol's daily overrides, retain all prior manual/generated records and record the new daily draws. |

Unknown legacy state, unrecognized calendar phase and Book mode without its explicit approval never receive a generic Clear substitute. Calendar corrections remain the existing separate audited functionality; this weather endpoint does not authorize date corrections.

## Context, mechanics and future integration

Current Scene and the existing sidebar continue to display the persisted `campaign.weather`; no second scene panel or weather dashboard is added. Generated descriptions combine the engine's condition, temperature and wind. The reused optional GM control shows the individual supported fields and provenance.

The bounded read-only geographic snapshot includes up to two earlier authoritative records from the current date (with an explicit truncation flag), so a manual change can be explained without treating repeated prose as weather evidence. It also includes receipt ID, recorded date/quarter, wind, precipitation, temperature, effects, approved modifiers, source class, campaign-wide region, cadence, seasonal phase and temperature/wind provenance. Private free-form GM review reasons are not copied into the public narrator's weather source label. Generated protocol provenance retains its source hash. Calendar/quarter/hex/terrain/region are the actual committed scene, never a proposed destination. Weather remains campaign-wide; forest, a creek or Dark Forest does not alter its distribution or imply flooding/supernatural cold.

The existing single narrator receives this context and a short instruction to use weather when relevant, without repeating it in every reply or turning local atmosphere into an authoritative weather change. Prose alone cannot update the clock, weather, inventory, character conditions or discoveries. The geographic-attribution-v2 validation and evidence-grounded clarification recovery are unchanged.

The retained approved v2.0 Lead the Way / Make Camp modifiers remain **campaign house rules**, not printed core-book bonuses. The current conversational journey handoff already refuses a nonzero weather navigation modifier it cannot safely resolve; it does not silently ignore it or invent a modified roll. Existing source-backed sheet/procedure adapters remain available where supported. Exposure notices from the supplied Book of Beasts transcription remain information for adjudication; this phase applies no Cold, Thirsty, damage, visibility penalty, shelter failure, forced march or supplies loss automatically. Seasonal temperature is a house rule; the original Book of Beasts/table photographs remain unavailable for independent verification. Actual fifth-printing core-PDF tests verify the retained calendar/procedure and library retrieval behavior, not the claim that this custom hex flower appears in those books.

For **7.4.4**, use `geographicContext` (calendar, actual quarter/hex, terrain/region, current weather ID and supported fields) or `currentWeather(session)` as read-only encounter inputs. Keep encounter rolls/history separate; weather generation is not an encounter trigger. For **7.4.5**, group existing `environment.weather` receipts by their saved in-world date/quarter; reference manual changes, persistent cadence and morning audit links. Do not infer weather history from repeated AI prose or disclose private GM audit reasons. No Journal regrouping or automatic weather Journal entry is implemented now.

## Validation

| Check | Result |
| --- | --- |
| Phase 7 regression suite | **270 passed** |
| Required retrieval check, actual fifth-printing core PDFs | **608 general + 289 original-PDF checks passed** |
| Existing Morning/transition suite | **68 passed** |
| Focused daily weather + flower tests | **27 passed** |
| Final focused weather/context/attribution checks | **31 passed** |
| Daily weather browser, desktop/mobile, current scene, authorized manual controls, replay, refresh/restart | **Passed** |
| Geographic provenance browser | **Passed** |
| Saved-roll talent browser | **Passed** |
| Conversational journey browser | **Passed** |
| Final production build and typecheck | **Passed** |
| Whitespace/diff check | **Passed** |

Counts overlap and are not an additive total. The final weather browser made three controlled conversation calls: one current-day query, one explicit Morning passage and one query after a manual ruling. Clock buttons and weather generation made zero provider calls. It checked the earlier same-day generated record in the narrator's bounded weather-change context after the manual update. Negative checks cover unauthorized weather/time, blocked legacy operations, unknown calendar phases, missing Book approval and SQL failure after weather staging; actual saved dice and flower snapshots match on retry.

Synthetic acceptance images: [desktop](phase743-weather-desktop.png) and [mobile](phase743-weather-mobile.png).

All development campaigns are disposable synthetic fixtures. Provider browser responses use a controlled SDK transport. No paid OpenAI requests or live Windows acceptance is claimed. The existing Thornmere sandbox and Ravenland Mysteries have not been opened or modified by these tests.

## Remaining limits

The original Book of Beasts and flower photographs were not provided; their transcribed exposure/temperature and wind-glyph caveats remain explicit. Weather exposure does not automatically mutate characters. A nonzero weather navigation modifier still uses the existing handoff's unsupported-procedure protection rather than a newly invented resolution. There is no future-date weather scheduler, unrestricted conversational time parser, new multi-day travel system, encounter generation or daily Journal redesign. Quarter-only overrides without an earlier saved daily baseline cannot reconstruct missing earlier conditions. Unmarked legacy weather and deliberately paused protocols remain under the existing GM's control. None of these limits is resolved by resetting a campaign or silently authorizing new rules.

## Windows Command Prompt update

The **code directory** remains the one you actually use:

```text
C:\Users\creba\Documents\Test 2\Forbidden-Lands-9980662ef73b8f5e0658a054a083a1fe04579360\ravenland
```

The **profile directory** is separate and stays in place:

```text
C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox
```

1. Stop the application with **Ctrl+C**. From Command Prompt, run the stopped backup from the existing code directory:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Forbidden-Lands-9980662ef73b8f5e0658a054a083a1fe04579360\ravenland"
   npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-743" --quiesced
   ```

   Choose an unused output name if that backup exists. Keep this backup; do not restore it as an installation step.
2. Download the pinned commit ZIP linked with this release. Extract it, then explicitly name/move the **extracted staging folder** to `C:\Users\creba\Downloads\Ravenland-743-Update`. Check that it contains a `ravenland` subfolder. This staging folder is created from the ZIP; it is not assumed to be an existing installed code directory.
3. Copy the new application source into your actual existing code directory, preserving local environment files, dependency/build folders, data and static map/image assets. Do **not** use `/MIR` or delete the profile:

   ```bat
   robocopy "C:\Users\creba\Downloads\Ravenland-743-Update\ravenland" "C:\Users\creba\Documents\Test 2\Forbidden-Lands-9980662ef73b8f5e0658a054a083a1fe04579360\ravenland" /E /XD node_modules .next .git data backups storage public /XF ".env*" "*.db" "*.db-*" "*.sqlite*" "*.pdf"
   ```

   Robocopy exit codes **0–7** indicate a completed copy; **8 or higher** means stop and inspect the reported failure. This phase has no new public assets, so the existing `public` map/image files are preserved. Retain `.env.local` and its existing absolute PDF/map/image paths.
4. With Node.js 24, install dependencies and launch from that same existing code folder, pointing to the same profile:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Forbidden-Lands-9980662ef73b8f5e0658a054a083a1fe04579360\ravenland"
   npm ci
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

   No clean-campaign, adoption, migration, import, reindex, date correction or weather reroll command is required. If using a production server, rebuild the copied source with `npm run build` before launching it with the existing profile settings.
5. Refresh with **Ctrl+F5**. The old folder's `998...` name does not mean its newly copied source is old. Ensure the terminal you started is this code folder and the application uses the existing sandbox profile.

## Live acceptance — do not manufacture elapsed time

- **A: preservation.** Open the existing campaign at Q32/Forest, 1st Springrise/Day. Confirm its current legacy starting weather, chat, map, images, rules, Journal, dice and sheets are intact. Opening/refreshing must create no new weather result.
- **B: ordinary conversation.** During normal play, a weather question should read current conditions without clock advancement or a new weather receipt. This is the normal one-provider conversation; no extra call is needed for weather.
- **C: next real Morning.** Continue supported play naturally. Do not force or rewind the live clock just to test this release. A legitimate committed Night-to-Morning (including an explicit authorized until-Morning instruction) establishes one new result. Current Scene and narration should agree. No Sleep healing, condition, resource or travel result is inferred from that clock instruction.
- **D: persistence.** Refresh and restart using the same profile. The same weather ID/draws/flower state should remain. Ordinary follow-up narration must not reroll it.
- **E: manual scope.** Prefer the disposable browser fixture for unusual overrides. When a real ruling is appropriate, the existing optional **Table GM → Weather · Table GM** control retains the actual selected fields and scope. Leave immediate replacement unchecked when resuming for a future Morning. Persistent manual weather intentionally pauses automatic generation.

The existing GM-only read-only geographic diagnostic can inspect the current weather context without an OpenAI call:

```text
/api/gameplay/geographic-diagnostics?campaignId=0c905858-9c39-4172-8a9b-a192ae549cf4&hex=Q32&query=weather
```

Inspect `runtime.codeDirectory`, `runtime.profile`, and `currentStateEvidence.projection.weather`/`calendar`. For full saved records, the reused weather control's existing authorized environment GET supplies `environment.weather`, current ID, flower and audit; no new bookkeeping panel is required. Do not repeatedly issue paid narration requests to diagnose installation or a weather failure. Report the actual API/Table GM error if a real clock commit fails; its prior weather/clock should remain intact.

## Changed paths

Implementation: `src/server/gameplay/daily-weather.ts`, `conversational-time.ts`, `completion.ts`, `shared-play.ts`, `shared-provider.ts`; `src/server/transitions/commands.ts`; `src/server/geography/context.ts`; `src/server/mutation-authority.ts`; `src/app/api/gameplay/weather/route.ts`; `src/components/simple-gameplay.tsx`, `environment-review.tsx`.

Verification: `tests/daily-weather.integration.ts`, `tests/daily-weather-browser.cjs`, `tests/fixtures/daily-weather-runtime.mjs`, `package.json`, this report and the synthetic browser screenshots. The original flower/data files, original PDFs, source library, character sheets, map, combat and talent implementations are unchanged.

# Phase 7.1A.1 — Genuine narration and visible provider failures

Branch: `feature/phase-7-narrative-gm`. Baseline: `171baae5970923e74f0d659c79108fda3fe04ad9`. The completion message links the pushed fix. Work is limited to this hotfix; 7.1B–D have not started. Phase 6 references remain at `41a274aeb15e66aeb86c7eff3f4a8322084fa15d`. No existing campaign, sourcebook, asset, calendar or saved roll is reset or migrated.

## Confirmed cause and request trace

The quoted sentence is the literal default in the old `sharedConverse` implementation. It initializes the reply to “It is … Describe what you do, roll normally on your sheets …” (or a Food/Water checklist when needs are due). It calls the provider only if `config.provider === 'openai' && config.configured`. Missing `OPENAI_API_KEY`, or explicit `RAVENLAND_AI_MODE=mock`, skips that call. The default is then persisted with author **AI Game Master**, status **complete**, and `model_calls=0`.

The actual `171baae` conversation module was executed in a disposable Night/V09 profile with networking disabled and a missing key. It reproduced **both reported replies verbatim**, with `model_calls=0`, zero network calls, status `complete`, and author `AI Game Master`. The generic instruction appears when needs have been satisfied; the Food/Water version appears when they are due. The new regression tests separately verify explicit mock mode with a present key also makes zero provider calls. The corresponding batch path similarly substitutes mechanical result summaries. This is the confirmed software defect: **an unavailable/disabled provider is silently presented as successful AI narration**.

The available workspace has no `OPENAI_API_KEY` in its process environment or application environment file. The new non-network configuration command confirms `configured=false`, `mode=auto`, `credentialsValidated=false`. This does not inspect the user's Windows process. Its precise configuration must be checked on that machine; we cannot honestly identify which Windows environment variable is missing or overriding another without that evidence.

The complete path is:

1. The play-page declaration submits the original message to `POST /api/gameplay/conversation`.
2. Server mutation, campaign, character and run authorization occur before shared gameplay proceeds.
3. `converse` routes an adopted shared profile to `sharedConverse`.
4. Explicit narrative requests bypass the deterministic activity/completion interpretation. Structured campaign context and scoped source excerpts are assembled; the full current player message remains `input`.
5. The shared response lane orders requests. `runSharedGM` checks configuration and context size, then uses the existing OpenAI Chat Completions SDK with retries disabled.
6. The JSON response is validated, saved to the existing batch receipt and conversation, and returned to the play page.
7. The UI renders the saved reply. A provider failure instead displays a service-error message and an alert, with the player input retained.

Investigation findings:

| Question | Finding |
| --- | --- |
| Valid server configuration? | No development key is available here. Presence alone does not validate a key; the CLI explicitly says so. Windows configuration is not remotely observable. |
| Real request attempted? | Not on the reproduced old no-key/mock path. Controlled SDK tests prove the configured path makes exactly one call per turn. Live acceptance remains blocked below. |
| Request succeeds/fails? | New diagnostics distinguish `not_attempted`, `succeeded`, and `failed`, including configuration, context, API and response-validation stages. |
| Storytelling prioritized? | The former prompt permitted description but emphasized mechanics. The revised prompt leads with immersive storytelling, responsive NPCs, meaningful choices and continuity. |
| Actual message/context supplied? | The controlled request audit verifies the exact message, Night/V09, Elyanna's current sheet, four original-source excerpts, and the preceding reply on the second turn. |
| Valid prose filtered? | Ordinary chat had JSON/text validation, not the old strict transition keyword filter. Shared transition narration did retain a separate 1,600-character cutoff; it now uses the shared 8,000-character narration bound. Valid narrative text is also retained when optional roll hints are null or malformed; those hints are ignored and diagnosed instead of discarding the story. |
| Successful response replaced? | No overwrite of an ordinary successfully validated reply was found. The old default survived when no call was attempted, or when exceptions were swallowed. New tests compare provider-text hashes with saved and displayed text. |

## Exact changes

The single shared provider adapter is reused for chat, saved-roll batches and shared transition narration. It validates server configuration, preserves the exact player input, uses current permission-aware state, and returns either genuine validated text or a typed service error. There is no new narrator, clock, inventory engine, activity controller or review form.

The system prompt permits sensory atmosphere, ordinary fictional developments, responsive NPCs and meaningful choices without rolling for every detail. Existing state, indexed rules, memories and prior conversation inform the reply. It prohibits prose from changing time, position, inventory, injuries, resources or other mechanical values. No model output is connected to a mechanical mutation operation.

Missing keys, mock mode, invalid configuration, authentication/model rejection, quota/rate limits, connection errors, timeout, invalid/empty JSON, refusal, truncation and oversized context are no longer disguised as GM storytelling. Saved dice remain saved even if their narration fails. Their application summary is labeled **Saved dice results** and followed by the explicit service error. A failed transition keeps its committed mechanical summary and states the narration failure; it does not repeat the transition.

The existing receipts cache errors as well as successes. Refresh/retrying the same request ID does not repeat a provider call. After correcting configuration, submit a new conversational message; historical replies and fallback messages are retained rather than rewritten or replayed.

## Safe diagnostics

Server logs emit `ravenland.shared_gm.provider` records containing:

- Application request ID, configured model and adapter (`openai` or injected `controlled`).
- Key-presence boolean, attempted flag, status and processing stage.
- Structured context size, duration, upstream HTTP status and provider request ID when available.
- A safe failure/fallback reason such as `missing_api_key`, `mock_mode`, `credentials`, `rate_limit`, `invalid_response` or `output_limit`.

Chat/batch receipts persist those diagnostics in their existing JSON metadata. Failed response rows are marked `provider_error`, not successful narration. The actual Table GM can inspect configuration and recent request status under **Shared dice history → Advanced · procedures and diagnostics → AI GM provider**. Other players receive the helpful service message without private configuration panels. No API key, upstream error body, source passage or full prompt is logged. Request/model identifiers are sanitized. The 96 KiB structured-context bound and no-retry policy remain in force.

A successful HTTP response from the conversation endpoint acknowledges durable message processing; callers must also inspect its `status` / `providerError` fields for provider outcome. The play page does this explicitly.

## Validation

The focused integration cases reproduce missing-key/mock failure, then test exact request/context preservation, success without replacement, a second coherent turn, persisted/reopened conversation, provider 401 and 429, malformed/empty/truncated responses, C.2 narrative routing, deterministic Table GM adjustments, longer shared transition prose, and a configuration failure after an already committed transition. The original private fifth-printing books are used by the fixtures.

The controlled Chromium acceptance uses the real play page, authenticated ownership and actual Table GM assignment, HTTP routes, source index and SQLite persistence. It sends the requested scene and a second natural action. Two **controlled SDK requests** contain the exact inputs, Night/V09, Elyanna's structured sheet and **four source excerpts each**. Provider response hashes equal the displayed/saved text. Refresh and server restart make no additional calls; clock, location, characters, inventory, injuries, resources, dice and Journal remain unchanged. A subsequent missing-key request shows an explicit alert and makes zero calls.

Both measured controlled contexts are **under 14 KiB**, with two atmospheric replies exceeding 150 characters. These are scripted responses through the actual SDK transport, **not live AI judgment or live credentials**. [Controlled browser screenshot](phase7-1a1-screenshots/controlled-narration-desktop.png).

The Phase 7 regression suite passes **125 tests**, including **13 focused narration cases**. TypeScript verification and the production build pass. Browser coverage includes the two-turn narration/error flow and the existing C.2 desktop/mobile dice, resource, Push, completion, source-library, image and restart workflow. The required retrieval check passes **608 general tests and 289 original-PDF tests**.

### Live-provider acceptance: BLOCKED

**No paid/live OpenAI call has been made.** No explicitly authorized development key is available, and the two-call authorization question remains pending. The guard was tested: the live command refuses to start without explicit authorization. Consequently, this report does **not** claim that a real OpenAI adventure scene has passed acceptance. 7.1B–D remain on hold.

The included live browser harness uses the same flow, but passes requests through to `api.openai.com` and audits only safe booleans, sizes, response hashes and provider request IDs. It caps the entire test, across server restarts, at two provider calls. It never substitutes controlled responses in live mode. It checks actual narrative display, second-turn context, refresh/restart persistence and unchanged mechanical state. A missing-key UI check uses no paid request. Live observations must replace this blocked status only after that harness actually passes with authorized credentials.

## Windows update and configuration

Stop the server with Ctrl+C. Use the existing checkout/profile; do not run setup or reset a campaign. In PowerShell, replace the example paths:

```powershell
$Checkout = 'C:\path\to\Forbidden-Lands'
$Profile = 'C:\path\to\phase7-development'
Set-Location $Checkout
git status --short
git switch feature/phase-7-narrative-gm
git pull --ff-only origin feature/phase-7-narrative-gm
Set-Location (Join-Path $Checkout 'ravenland')
npm ci
npm run phase7:ai-status
notepad .env.local
```

Preserve local edits and stop on a failed command. In **`Forbidden-Lands\ravenland\.env.local`**, use your own server-side development credentials:

```dotenv
OPENAI_API_KEY=<your development OpenAI API key>
RAVENLAND_AI_MODE=openai
OPENAI_MODEL=gpt-4.1-mini
```

Do not use a `NEXT_PUBLIC_` key or place credentials in the campaign profile, sourcebook database, Git or chat. Existing process-level environment variables override environment files; remove an unintended process-level `RAVENLAND_AI_MODE=mock` or stale key/model override. Preserve unrelated existing configuration.

```powershell
npm run phase7:ai-status
npm run dev:phase7 -- --directory $Profile --port 3000
```

`configured=true` means only that a nonblank key is present. It is **not** a paid API health check. Restarting is required after changing configuration. Open the existing campaign play page at http://127.0.0.1:3000, hard-refresh, and submit the forest request as a **new** message. Check the saved reply and provider diagnostics. Old fallback messages are not deleted. An invalid key/model, quota issue or unavailable provider now produces an explicit error and request ID.

### Explicitly authorized live test

This test creates and deletes its own disposable profile and does not alter `$Profile` or Ravenland Mysteries. It requires the two original PDF fixtures and Playwright/Chromium. Install browser test dependencies only if absent, without changing the project lockfile:

```powershell
npm install --no-save --package-lock=false playwright
npx playwright install chromium
$env:RAVENLAND_REAL_SOURCEBOOK_DIR = 'C:\private\original-sourcebooks'
$env:RAVENLAND_LIVE_NARRATION_AUTHORIZED = 'two-development-calls'
npm run test:shared-narration:live
Remove-Item Env:RAVENLAND_LIVE_NARRATION_AUTHORIZED
```

Setting that authorization flag explicitly permits up to two paid development API calls. Do not set it until the account owner authorizes the calls. The test loads the development key from the server environment/application environment file and requires a real provider request ID and verified response hashes. Failure is reported as failure, never relabeled as a controlled/live success. Keep the existing server stopped while running browser tests to avoid the Next development lock.

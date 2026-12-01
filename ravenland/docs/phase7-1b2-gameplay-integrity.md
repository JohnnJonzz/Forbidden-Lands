# Phase 7.1B.2 — Gameplay integrity and automatic Chronicle verification

Branch: `feature/phase-7-narrative-gm`. No Phase 7.1C/D development, live campaign correction, reset, new campaign, or clock controller is included.

## Acceptance status

**Automatic Chronicle acceptance with a real AI provider remains BLOCKED / UNVERIFIED.** This environment has no configured development OpenAI key, and paid-call authorization has not been supplied. No paid calls were made. A manually populated Journal entry is not evidence of automatic generation. Controlled provider fixtures and screenshots below establish application wiring only, not genuine AI authorship or narrative quality.

The new independent browser test clicks Generate Chronicle, sends date/IDs without transcript or draft text, inspects the saved selected-day context, waits for the provider result to populate the draft, and clicks Save to Journal without editing or copying anything. It compares the provider response hash with displayed text, provenance and the persisted Journal entry. It also refreshes and verifies persistence and unchanged mechanics. The controlled test covers recorded Evening and Night events: difficult camp, foraging, watch, fox and leaf carving. It does not invent unrecorded Morning/Day events.

## Confirmed defects and fixes

- The completion matcher required the imperative at the start of the sentence. “Food rolls have been made, please complete the Night Quarter Day.” therefore reached ordinary narration. It now recognizes that imperative after the introductory clause, while excluding questions, hypotheticals, quotations and negations. Completion goes through the existing typed service. Blocked/completed responses require its actual result; a completed response requires the matching committed receipt. Prose cannot advance the clock.
- Properly tagged Food/Water sheet rolls already applied their die effect and wrote a daily receipt, but duplicate legacy daily roll requests could remain pending. Transactional reconciliation retires those duplicate requests from corroborated current-day receipts without rolling, reducing dice, damaging characters or recovering conditions again. Unrelated untagged D8 rolls no longer automatically bind to daily consumption checks. The sheet now distinguishes saved resource effects from optional sharing with the GM.
- Night narration could select an older pending Evening receipt. Completion now passes its exact receipt ID to narration, including its committed new clock. Retrying does not complete another quarter. Real Cold/warmth requirements remain enforceable; a narrative ruling cannot waive actual warmth.
- Chronicle retrieval lacked sufficient day-wide coverage and structured activity/consumption context. It now distributes bounded message retrieval across recorded quarters, includes dated activities, committed completions, public Journal/canon and consumption receipts, excludes application placeholders, and deduplicates repeated text only during retrieval. Current activity declarations are explicitly distinguished from completed quarters. Very long days remain bounded context, not a promise to include every message.
- New generated candidates appear directly in the draft field and can be saved without manual editing or a separate replacement step. Candidate promotion protects concurrent Journal edits. Failures retain existing work and display the provider error; no canned summary or copied-history fallback is substituted.
- Journal/Chronicle provenance now distinguishes manual, controlled-provider, OpenAI-generated, edited and legacy/unverified text, with text/context hashes and provider request ID when available. Older manual entries are never retroactively treated as generated evidence.
- The shared GM receives verified mechanics and instructions to make a concrete skill decision where warranted, permit harmless observations, and maintain concise, varied continuity. Controlled tests verify plumbing and decision requests; genuine model judgment remains subject to live acceptance.

These are confirmed reproducible code defects. The available cloud profile is an older Evening snapshot without the reported eight saved rolls; it is not the failing Windows profile. No claim is made that the actual Windows roll provenance was inspected or repaired. Its campaign was not modified.

## Safe resource review

First make a stopped backup. The read-only command below reports date/run, saved die identity, tagged versus untagged results, effect receipts, pending daily checks and GM submission batches. It does not expose transcripts, sourcebook bodies or credentials:

```powershell
npm run phase7:resource-status -- --directory $CampaignDirectory
```

In shared play, Table GM can reconcile existing corroborated Food/Water receipts. This retires duplicate legacy checks and writes an audit; it does not replay effects. If identity is ambiguous, choose one existing saved result, its resource, explicitly confirm its effect was already applied, and give a reason. The service refuses conflicting tags, wrong dates/runs, unsupported dice, inconsistent current resource values and overwriting an existing daily decision. Missing provenance requires review, not another guessed roll. Actual missing needs or warmth must still be resolved through existing typed controls. Sharing a saved roll with the GM is not a prerequisite for an already committed resource effect.

## Validation

- Typecheck and Next.js 16.4.3 production build **passed**.
- Phase 7 regression: **168/168 passed**, including 11 focused integrity cases and five independent Chronicle generation cases.
- Original-PDF retrieval regression: **608 general tests and 289 real-PDF tests passed**.
- Controlled Chromium regressions passed: shared narration (two calls; refresh/restart and visible missing configuration), shared play (four calls; normal sheet dice, resources, one transition and restart), and existing Daily Chronicle (five total calls, three Chronicle; edit/save, errors, date selection, permissions and restart).
- Independent automatic Chronicle browser: **passed with one controlled call**, no manual text input, automatic draft, unedited Save, five event categories spanning recorded Evening/Night, response/display/Journal hash equality and unchanged mechanics. Provider request ID `req_controlled_integrity` is a fixture identifier, not an OpenAI request. Controlled response SHA-256: `a91db606019f961e3d18ea40f8ee60e2681a832266a741a9891844c519dc315a`.
- Original-PDF regression used the private fifth-printing Handbook and GM Guide; no PDFs, extracted bodies or private databases are committed.
- Controlled gameplay-integrity browser **passed** using disposable reconstructed data, not a copy or mutation of Ravenland Mysteries: eight actual sheet resource buttons, no second submission, one-time step-downs, zero stale daily checks, grounded blocked narration, genuine warmth, Night-to-Morning once, restart and mobile rendering (three controlled calls).
- Independent automatic Chronicle browser test uses no manual transcript/title/draft input, one controlled provider response, unchanged unedited save, day-wide source coverage and hash equality.
- Live test guard was run without authorization and correctly refused before any provider call. This is a guard check, not a passed live test.

Controlled screenshots are under [phase7-1b2-screenshots](phase7-1b2-screenshots). Their filenames explicitly identify controlled Chronicle content.

## Windows update from a ZIP

1. Stop all Ravenland servers. Keep your existing campaign/profile and assets at their current absolute paths. Retain the old code folder for rollback. Download this branch's ZIP and extract into a new code folder, then open PowerShell in its `ravenland` subfolder. Use Node.js 24 or newer. Copy your existing `.env.local` privately into that folder; never upload it to GitHub or paste the key into chat.
2. Use your actual existing profile path below, not a newly created campaign. The backup destination must be new and outside the profile directory, with an existing parent directory.

```powershell
npm ci
$CampaignDirectory = 'C:\replace-with-your-existing-phase7-profile'
$BackupDirectory = "$CampaignDirectory-backup-before-71b2-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
npm run phase7:backup -- --directory $CampaignDirectory --output $BackupDirectory --quiesced
npm run phase7:daily-chronicle -- --directory $CampaignDirectory --backup $BackupDirectory
npm run phase7:resource-status -- --directory $CampaignDirectory
npm run phase7:ai-status
npm run dev:phase7 -- --directory $CampaignDirectory
```

The adoption command idempotently ensures existing schema `008_daily_chronicle` and reports milestone `7.1B.1`; B.2 adds no SQL migration and does not replace campaign data or replay historical rolls. The profile must already have Phase 7.1B adoption. Hard-refresh the browser after starting. Open the campaign play URL printed by the launcher. Use Chronicle Generate, optionally edit, then Save to Journal. A configuration/provider error must be visible if generation fails.

## Real-provider acceptance still needed

Provision a development-only `OPENAI_API_KEY` in server `.env.local`; optional `OPENAI_MODEL` selects the supported configured model. The status command is non-network and incurs no API charge. Genuine acceptance requires explicit authorization for one development call. Do not set the authorization flag merely to bypass this requirement.

After authorization, stop the normal dev server to avoid the Next development lock. Install browser tooling locally if absent and make the original private fifth-printing sourcebooks available using the fixture README. The harness creates only disposable test data, uses the real SDK/transport, permits exactly one Chronicle provider request and records safe request/context/response hashes rather than credentials or text:

```powershell
npm install --no-save --package-lock=false playwright
npx playwright install chromium
$env:RAVENLAND_REAL_SOURCEBOOK_DIR = 'C:\replace-with-private-sourcebook-folder'
$env:RAVENLAND_LIVE_CHRONICLE_AUTHORIZED = 'one-development-call'
npm run test:chronicle-generation:live
Remove-Item Env:RAVENLAND_LIVE_CHRONICLE_AUTHORIZED
```

The test must demonstrate Generate → saved-day context → actual OpenAI response → automatic draft → unedited Save to Journal → refresh, with unchanged mechanics and relevant recorded-day events. A controlled run (`npm run test:chronicle-generation:browser`) does not satisfy this requirement. Successful paid transport alone also does not establish narrative coverage; the harness checks both. Review actual narrative quality as well. No live acceptance claim is made in this report.

For rollback, stop all writers, retain the newer profile separately, and restore database, profile manifest and associated image/sourcebook trees together from the verified stopped backup at their original paths. Do not merge SQLite files or leave newer WAL/SHM files beside a restored database. Code-only rollback does not restore data; full data rollback discards post-backup changes.

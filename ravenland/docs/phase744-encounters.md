# Phase 7.4.4 — Geographic encounters and pacing

## Preimplementation audit

At `7a00b19`, `journey/encounters.ts` only associates existing mechanical combat with legacy expedition entries. `narrative/encounters.ts` already performs a numeric lookup against the indexed original Guide's terrain matrix. `quarter-resolution/director.ts` verifies the original Handbook frequency passage and extracts only bounded original public read-aloud using reviewed boundaries. Its `quarter_encounter_checks` ledger depends on legacy Day Tracker IDs/statuses and has no complete source-version, repetition, presentation or outcome history suitable for conversational play. Reusing that controller would restore disabled activity gates.

The original fifth-printing Handbook, printed p150 (Keep Watch continuation), gives the rule of thumb: one encounter roll per hiking quarter, once per day when staying in a hex, with GM discretion over frequency. Scouting detects a threat; it does not cancel the encounter check. The Guide, printed pp146–147, uses D66 in the *current hex's* terrain column and explicitly recommends normally not rolling when entering an adventure-site hex. That recommendation is printed guidance, not a newly invented pacing rule. Additional cooldown/approach/repetition policies must be labeled configurable house rules. The selected public read-aloud is distinct from private GM explanations and stat blocks.

Simplified travel commits actual entered prefixes and completed quarters in `prepareJourney`, with stable segment IDs in shared-batch packets. Explicit stationary clock passage uses `prepareTimePassage` or the existing GM clock control. These are the integration points; neither weather generation nor ordinary chat will trigger a check. Current geography/weather are already bounded read-only projections. Existing knowledge capture can persist significant public NPC/location relationships and labeled claims without a competing world model. `combat_encounters` remains solely the mechanical combat authority; random selection must never auto-create combat.

A small additive encounter receipt ledger is necessary because the existing legacy ledger cannot express the required independent eligibility/selection/presentation/outcome lifecycle or retain exact replacement draws. No existing campaign, conversation, sourcebook, map or combat record is migrated into fictional past encounters. Previously ended combats lacking an in-world clock cannot be timed from a wall-clock timestamp; new completed combats can retain an optional real campaign-clock stamp for pacing.

## Implementation and policy

Migration 030 adds one encounter-history table and private per-profile dice entropy. It does not reconstruct past encounters, change a campaign, reindex books or adopt another profile. HMAC-derived unbiased D6 faces are stable across rollback/retry; players cannot select outcomes by choosing request IDs. A unique receipt is keyed to the committed hiking segment (including partial/two-hex movement), or canonical stationary date. Chat, map reads, refresh and weather alone never draw.

Eligibility precedes deterministic pacing, then the original terrain lookup, saved selection and accepted presentation. Original fifth-printing table has **43 entries**. Receipts retain actual terrain/region/weather/period, document/hash/chunk/entry identity, every original and replacement draw, policy snapshot, presentation scene, outcomes and linked existing knowledge. No random result creates mechanical combat. Failure leaves a selected result pending; an ordinary later conversation resumes it without reroll. Departure defers the event at its original location, rather than moving it with the party. Source-incomplete results remain diagnostic, never substituted with invented tables.

Default **house rules**, separate from printed frequency/site guidance: one quarter of breathing room after presented source scenarios, significant captured scenes or newly clock-stamped completed combat; one verified imminent approach suppression per known site/day; prioritizing established site content during stationary stays (the printed site recommendation concerns entry); at most three recorded draws when rejecting a repeated positive entry. Genuine zero is final. Forest Fire (26) may repeat after four elapsed quarters; Teramalda (30) and Trader of Souls (41) recur with established identities. Other entries are single-use until the Table GM reclassifies them. The four-quarter repetition gap expires even when nothing happens. Exhausted unique content produces an explicit repetition diagnostic, not fabricated substitutes, permanent safety or accumulated ambush debt. Existing combat, pursuing threats and navigation mishaps take priority and are never removed by pacing. Scouting is detection evidence, not encounter immunity; generic escape is not inferred from unrelated dice. Only the source-backed distant procession decline or a genuine negotiated scene can close automatically; other outcomes retain existing mechanics or optional GM adjudication.

Existing Table GM controls contain an optional collapsed pacing section, with audited settings and reasons. GET `/api/gameplay/encounters?campaignId=…&actorId=…` is actual-Table-GM-only and exposes receipt/source diagnostics. The player conversation contains no table numbers, source internals or new management steps. Optional resolve commands require actual GM authority and a current revision; legacy gameplay restrictions remain intact.

The existing single narrator receives bounded public local geography, known placed sites, approved public NPC/faction accounts and explicitly unlocated leads. A published heading verifies a name's existence, never its placement. Connections are optional new fiction or NPC claims, captured through existing evidence-linked memories without rewriting locked canon. Original public openings remain separate from bounded private source constraints. Global geographic privacy/provenance validation remains in force. A source opening conflicting with privacy is held for diagnosis, never displayed as a technical redaction or rerolled. No second provider call is added. Future Chronicle generation can read durable presented messages; detailed history supports later extensions without exposing internal table bookkeeping.

## Windows ZIP update (Command Prompt)

1. Stop the running application with Ctrl+C. Do not delete or replace the sandbox. Take the existing stopped backup:

```bat
cd /d "C:\Users\creba\Documents\Test 2\Forbidden-Lands-9980662ef73b8f5e0658a054a083a1fe04579360\ravenland"
npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-Before-744" --quiesced
```

2. Download the release commit ZIP from GitHub and extract to a **new staging folder**. Copy the staged `ravenland` source into the existing code folder, preserving its `.env.local`, local assets and absolute map/image/sourcebook paths. Never copy over the sibling sandbox. Do not copy staging `.env` files, private data, `node_modules` or `.next`. Prefer the exact commit ZIP over the moving branch ZIP.
For example, after extracting the ZIP, set `UPDATE_RAVENLAND` to its extracted `ravenland` folder and copy without deleting destination files:

```bat
set "UPDATE_RAVENLAND=C:\Users\creba\Downloads\Forbidden-Lands-EXTRACTED-COMMIT\ravenland"
robocopy "%UPDATE_RAVENLAND%" "C:\Users\creba\Documents\Test 2\Forbidden-Lands-9980662ef73b8f5e0658a054a083a1fe04579360\ravenland" /E /XD node_modules .next .git public data assets uploads /XF .env .env.* *.sqlite *.sqlite-* *.db *.db-*
```

Replace `Forbidden-Lands-EXTRACTED-COMMIT` with the actual extracted folder name. Robocopy exit codes 0–7 are normal; 8 or higher means a copy failure. This deliberately preserves the installed public assets, including map/images, and never mirrors/deletes the destination.

3. In the existing code directory:

```bat
npm ci
npm run typecheck
npm run build
npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
```

Keep existing `.env.local` credentials/settings. Migration 030 runs through the existing application migration path; no campaign reset, library recovery, reindex or new campaign is needed.
4. Refresh the existing campaign. Check its unchanged location/date/weather/characters and recovered Rules Library. An ordinary question must not roll an encounter. Optional Table GM pacing settings can be inspected without drawing. Use a disposable campaign for forced frequency tests; do **not** advance Thornmere solely for acceptance. A naturally committed hiking quarter or stationary passage will create its first eligible receipt. Inspect GM-only diagnostics for the source version, terrain, dice and pacing reason. Refresh/restart must preserve them.

No live Windows sandbox or paid OpenAI acceptance is performed by the controlled test suite.

## Verification record

Tests use disposable synthetic profiles with the actual fifth-printing private Guide and Handbook. The encounter browser uses a controlled SDK transport, a deliberately selected original Forest result and real HTTP authorization/presentation/persistence; real saved-roll hiking is independently exercised by integration tests. This is not live Windows or paid-model acceptance. Private books, extracted source bodies, profiles and credentials are excluded from the commit.

Release checks: `npm run typecheck`; `npm run build`; `npm run test:phase7`; `RAVENLAND_REAL_SOURCEBOOK_DIR=/tmp/ravenland-private-sourcebooks npm run test:retrieval-check`; `npm run test:morning-transition`; the encounter director integration suite; controlled encounter desktop/mobile browser acceptance with GM/player authorization, replay, refresh and restart; existing daily-weather, exact-Q32 geographic-provenance, roll-talents and conversational-journey browsers. Build retains three pre-existing Turbopack dynamic-filesystem tracing warnings from geographic diagnostics. No new warning suppression or unrelated build configuration changes were introduced.

Final results: **289/289 Phase 7**, **608/608 general regressions**, **289/289 required original-PDF tests**, **68/68 Morning-transition tests**, and all 19 encounter cases passed (included in Phase 7). The final stationary-site policy assertion also passed independently. Typecheck and production build passed. All five controlled browser suites passed: encounter presentation/persistence (two messages → two provider calls; replay/refresh/restart → zero additional calls), daily weather, exact live-Q32-shaped geographic recovery, roll talents and conversational journeys. Desktop/mobile encounter rendering was visually inspected. These are controlled-provider and real-local-sourcebook results, not a claim of live Windows or paid-model acceptance.

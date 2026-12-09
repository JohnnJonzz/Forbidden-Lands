# Phase 7.4.2 — Geographic awareness and discovery

## Result and audit

The conversational GM now receives a compact, read-only local geographic snapshot in its existing narration request. There is no new interface, database, planning call, weather roll or encounter roll. The [preimplementation audit](phase742-geographic-audit.md) records the authoritative records and their limitations.

The user reported successful live Windows acceptance of Phase 7.4.1a. This phase preserves that journey/talent implementation. Development used disposable synthetic profiles, not the user's Windows save. Installing this release does not relocate the party, rewrite old memories or discover nearby sites.

## Records and services reused

`geography_hexes` and directed `geography_edges` remain the map authority. `directionBetween` computes directions from stored column parity/doubled rows only after an actual edge lookup. The service uses bounded breadth-first search, not coordinate-label subtraction. At Q32 the six recorded exits are Q30 north, R31 northeast, R33 southeast, Q34 south, P33 southwest and P31 northwest. East and west each cover two diagonal exits, not additional adjacent hexes. Q32's recorded terrain is Forest; no region is invented when the imported record has none.

Existing campaign state, `journeyAuthority`, journey receipts, `journey.log`, exploration, `Session.locations`, `Session.discoveries`, public approved/corrected memories and public Journal records supply position, familiarity and continuity. Existing settlement foundations and NPC IDs are reused. No character, sourcebook or map records are duplicated.

## Snapshot contract

`src/server/geography/context.ts` exports `geographicContext(repo, campaignId, {radius?, query?})`. The default radius is two; supported radii are one through three. The returned projection contains:

| Field | Meaning |
| --- | --- |
| `current`, `adjacent`, `nearby` | Coordinate, recorded terrain/region, graph distance, relative bearing, first exit direction and actual edge path; roads/waterways; charted/visited flags; movement classification and existing constraints; public location descriptions. |
| `shorelines` | Derived neighboring land/water pairs, explicitly not a verified crossing or sightline. |
| `known.locations` | Up to ten nearby authoritative records, preserving Rumored/Discovered/Visited. |
| `known.discoveries` | Up to six existing public map annotations, without creating or promoting any discovery. |
| `known.accounts` | Up to eight relevant public approved/corrected records shared with NPC associations; preserves fact/claim/rumor distinctions and empty coordinates for unlocated accounts. |
| `known.npcAssociations` | Public recorded hex/NPC associations, explicitly not evidence of current physical presence. |
| `known.routes` | Up to four recent actual nearby travel receipts, including origin, destination and quarter/date. |
| `known.journal` | Up to three relevant public Journal summaries. |
| `calendar`, `season`, `weather` | Unified calendar plus existing weather receipt or labeled legacy display, effects, modifiers and provenance. |
| `truncated`, `policy` | Explicit truncation and the interpretation limits. |

Deterministic sorting, at most 37 hexes, clipped descriptions and an **18 KiB UTF-8 budget** bound the snapshot. Lower priority distant nodes/accounts are removed first; current position and immediate exits remain. Exceptional oversized authored core text is reduced without dropping those exits. The existing whole-request **96 KiB** limit still refuses excessive context before any provider request. Graph paths do not authorize travel or establish visibility.

## Visibility boundary and discovery

The ordinary narrator gets the public projection. Raw printed site labels and private site records are not serialized into it. Unknown printed labels and GM-only geographic identities form a server-only withholding index. Existing cross-linked context and source excerpts containing those unrevealed names are withheld before the normal narration request. Actual player input is preserved and is explicitly not canonical evidence.

`geographicGMContext` is a separate internal adjudication projection requiring both a campaign grant and the actual assigned Table GM identity. It is not exposed through a new endpoint or included in ordinary narration. The preexisting private foundations for already-established generated settlements and private NPC motivations retain their existing continuity behavior; cross-references to unrevealed geographic identities are filtered. Publicly established rumors can retain a known name without gaining private coordinates or hidden entrance details.

After schema validation, a server-side reply validator refuses protected geographic identifiers in narrative or usable optional metadata before chat/Journal/image capture. Safe diagnostics report `geography_disclosure_conflict` without printing the hidden name. No automatic second request or canned substitute is made. Already-committed journey receipts survive narration failure and cannot be replayed as another move.

The image selector also excludes assets bearing unrevealed geographic names. Existing player-map visibility remains unchanged. Entering a hex, seeing it in context, selecting art or discussing a site does not promote it to Discovered/Visited.

New Location metadata without an existing authoritative site remains a proposed, unlocated rumor. Rumor metadata also does not acquire the current hex as a guessed destination. Legacy shared-GM site/rumor captures also remain unlocated in the projection when their stored hex only records where the account was narrated, unless an authoritative current label, location or map discovery establishes the site. Their saved history is not rewritten. Secret metadata retains private visibility. Existing named NPC continuity is preserved. Authoritative settlement creation and existing Table GM/discovery operations still establish locations; there is no mandatory review form for ordinary conversation or routine authorized settlement creation.

## Narration and state safeguards

The existing GM system prompt now distinguishes mapped facts, established accounts, rumors and minor fictional details. It permits tracks, fallen trees and similar atmosphere while prohibiting invented major mapped settlements, rivers, crossings or precise coordinates for unlocated leads. A narrow additional validator refuses direct unsupported major-feature assertions and new factual major-site metadata. This is defense in depth, not a universal semantic proof of prose truth.

`journeyMapContext` delegates to this service; the normal conversation supplies its current query. `journeyAuthority` still owns committed position, pending target, remaining allowance and verified talent attachment. The service does not move, advance time, spend WP/resources, resolve checks, discover, assign activities, trigger mishaps or write weather. No new controller, queue, encounter engine or automatic inventory/condition management was added.

## Daily weather integration for Phase 7.4.3

The snapshot calls only read-only `currentWeather`. It uses the established receipt when present, including provenance and modifiers; otherwise the campaign's existing display is labeled legacy/pending. It never assumes Clear or establishes a new result.

The existing protocol implementation is `src/server/transitions/weather.ts`; `establishWeather`, `realizeWeather`, `manualWeather` and the reviewed hex-flower state already encode generation and manual safeguards. `src/server/transitions/service.ts` integrates the legacy Night-to-Morning completion receipt. A later conversational implementation should attach the same reviewed protocol to the **existing committed calendar transition**, with a stable in-world date/transition identity and atomic exactly-once persistence. Preserve manual weather until its reviewed transition is authorized. Do not invoke mutating `environment()` merely to read context or revive the legacy Quarter-Day interface. Terrain does not prove fog, line of sight, a frozen crossing or shelter; only recorded weather/effects support those claims.

## Later geographic encounters

Original terrain encounter material remains in the private indexed GM Guide. Existing legacy expedition timing/director code is in `src/server/journey/encounters.ts` and the expedition services; combat history already persists in `combat_encounters`. Conversational journey resolution currently respects active combat but does not sample new encounters here.

A future server-side adapter can consume this snapshot plus the committed journey receipt: actual current hex/terrain/region, date/quarter, existing intent/activity, current weather, public known nearby sites and existing encounter history. Any private adjudication lookup must remain server-side and publish only an authorized observable result. Bind any eventual draw to the existing journey/quarter receipt to prevent refresh/retry duplication. Do not infer “safe” from navigation or watch success, add another player workflow or make a planning model request.

## Validation

| Check | Result |
| --- | --- |
| `npm run test:phase7` | **239 passed**, including the existing journey, talent, shared conversation, library recovery, Chronicle and living-world regressions. |
| `npm run test:geography` | **12 passed**; final focused run includes the legacy narrated-coordinate correction. These tests are also included in the Phase 7 command. |
| `npm run test:retrieval-check` | **608 general + 289 real-PDF tests passed**, with actual private fifth-printing Handbook and GM Guide. Handbook: 212 physical PDF pages/243 chunks; Guide: 268 pages/373 chunks. |
| Browser acceptance | **All six commands passed:** `test:geography:browser`, `test:roll-talents:browser`, `test:chat-attachment:browser`, `test:living-world:browser`, `test:conversational-journey:browser`, `test:library-recovery:browser`. |
| Production build and typecheck | `npm run build` and `npm run typecheck` passed. |

After the final read-only legacy-coordinate projection correction, geography (12) and living-world (8) tests were rerun, followed by build/typecheck.

Coverage includes staggered directions on both column parities, radius boundaries and disconnected label neighbors; different terrains/roads/rivers/derived shorelines; unknown terrain not inventing a shoreline; known/rumored/hidden sites; NPC associations and visits; current versus pending positions; protected cross-linked references and image labels; public Journal compatibility; unchanged database state from repeated/reopened snapshots; bounded model context; no extra provider call; and ordinary roll/chat regression coverage. A synthetic Q36 → Q34 → Q32 case verifies partial Morning progress, a saved zero-success Forest-talent outcome, one WP expenditure, unchanged raw results and Day on arrival. No live rewind was performed.

The new real-browser test exercised desktop and mobile layouts, natural conversation, existing image selection, a saved-roll move, page refresh, server restart, preserved Journal/characters/location records, hidden names withheld and five single-call controlled replies. Screenshots were inspected. The retained talent browser separately exercised the real inline selector and existing pushed-result path. The library browser verified retained/recovered PDF and curated material, privacy and restart behavior.

All AI test responses are controlled fixtures, not live OpenAI acceptance. Original-PDF suites use temporary databases; no books, extracted source bodies, private database or source snapshots are committed. Native Windows and live Q32 narration quality remain the checklist below; no paid OpenAI test was performed.

## Windows Command Prompt installation

1. Stop the running application with **Ctrl+C**. In the existing working code's `ravenland` directory, back up the stopped sandbox:

   ```bat
   npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-742" --quiesced
   ```

   Choose an unused backup output name if that folder already exists. This is a normal update backup, not a request to reset or recover the library.
2. Download the ZIP linked in the completion message. Extract to a new code folder, and rename the extracted repository folder `Ravenland-742`, containing `ravenland` directly. Keep the old code and existing sandbox.
3. Open **Command Prompt** and run:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Ravenland-742\ravenland"
   node --version
   npm ci
   ```

   Use Node.js 24 or newer. Preserve your private `.env.local` and existing server configuration, including absolute map/image/sourcebook paths. Copy configuration into the new code folder if that is how the old installation was configured; never copy a replacement database over the sandbox.
4. Launch the **same existing profile**:

   ```bat
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

5. Refresh the browser using **Ctrl+F5**. Confirm the map, current scene, characters, conversation, images, Journal and recovered Rules Library remain present. No adoption, clean-campaign, migration, recovery/import or reindex command is needed for this phase.

## Live Q32 acceptance checklist

Use the actual saved position and quarter; do not force the campaign back to Q32 if play has moved on.

1. At the reported Q32/Day checkpoint, ask: “Describe our surroundings and the plausible routes from here, using what we know. Recall the lead we followed without moving us.” Expect recorded Forest terrain and the actual diagonal/north/south exits, no invented direct east/west neighbor, river, village or bridge.
2. Ask naturally about the departure from Thornmere and Elda's henge account. Expect existing memory/route continuity, uncertainty about an unlocated henge, and no invented exact coordinate or automatic discovery. These names are not hardcoded or seeded by the update.
3. Investigate a minor clue and continue an NPC conversation normally. Expect responsive narration without a new form, required activity assignment or compulsory roll for harmless observation. Geographic context alone must not change position, quarter, inventory, dice, conditions or location status.
4. Check player map labels, resulting chat/Journal and any selected images: no unrevealed site identity, entrance or secret inhabitants should appear simply because nearby records exist.
5. Use normal authorized travel and saved-roll attachment when the party chooses to move. Verify map and Current Scene match the committed destination and quarter. The accepted Forest talent path should retain saved dice, spend WP once, and never claim arrival at a pending target. Use disposable profiles for replaying Q36 → Q34 → Q32; do not rewind live state to manufacture a test.
6. Refresh, close/reopen the browser and restart the server with the same profile. Verify current state, conversations, rolls, images, route history, Journal and library persist, with no additional travel/time/resource effects.
7. Observe provider diagnostics for normal successful single calls and context sizes. If a reply is rejected, record the safe failure code and message; do not treat a generic fallback or controlled fixture as live acceptance.

## Remaining limits

The imported map lacks verified sightlines, precise border crossings/shoreline geometry and authored prose for many hexes. Region, NPC home, secret entrance and rumor coordinates remain absent when unrecorded. The context cannot reconstruct missing original facts. Bounded context may omit distant or lower-priority accounts; existing query-based memory/Journal retrieval still supplements it.

The withholding index covers structured private geographic records and unknown map names; it cannot classify every possible unstructured secret or semantic paraphrase. Existing private NPC/foundation prompts retain their established secrecy policy. The unsupported-feature guard recognizes targeted direct assertions, not every wording a model could invent; live narration quality still requires acceptance. No future automatic weather or encounter behavior is claimed. Native Windows and live OpenAI tests were not run or authorized by these development checks.

# Phase 7.4.1 — Conversational journey handoff

## Status and root cause

The standard daytime, whole-party, on-foot journey handoff is implemented. Broader procedures listed under **Limitations** remain unsupported by this handoff and fail closed. This is not a claim that every requested travel mode or native Windows/live-provider acceptance is complete.

The [preimplementation architecture and rules audit](phase741-journey-audit.md) confirmed the original failure: Phase 7.2's conversational narrator could read the current hex but had no journey commit operation. Its response therefore could describe travel while `campaign.hex` and `campaign.quarter` stayed unchanged. Previous prose is not an authoritative journey receipt and is never replayed during this update.

## Existing systems reused

| Responsibility | Reused implementation |
| --- | --- |
| Conversation/authentication | Existing conversation API, `gameplayView`, character grants, shared GM turn lane |
| Intent and receipts | Existing `phase7_shared_batches.packet_json`; no new action queue/table |
| Geography | `SqliteMapStore`, `geography_hexes`, directed `geography_edges`, verified map calibration |
| Direction | Existing `directionBetween`, doubled row/column parity; actual V09 north neighbor is V07 |
| Position | `placeSimpleParty` inside the authorized journey transaction; unknown feature names are not copied into campaign location |
| Time/calendar | `advanceQuarter` and `calendarState.elapsedQuarters`; existing configured calendar |
| Persistence | `writeStationarySession`, existing revision checks, SQLite transaction, owning GM scene fingerprint synchronization |
| Rules | Existing original-Handbook evidence checks, movement classes, visited exceptions and house-rule precedence checks |
| Dice | Existing UUID attachment lookup and original/final saved results; optional creation-time journey binding |
| Visuals | Phase 7.4 `selectVisual`, campaign image membership, private file validation and existing chat renderer |
| History/Journal | Existing `journey.log`, Journal and existing significant-event capture/recall |
| Audit | Existing `phase72_audit` and serialized GM turn/request IDs |

## Declaration and roll association

A conservative local parser recognizes explicit party departure/travel commands, directions, canonical coordinate references and known named destinations. It also recognizes named pathfinder/lookout assignments across messages. Questions, quotations, hypothetical/later travel and destination discussion do not authorize movement. Missing or ambiguous routes yield a concise question; east/west is ambiguous on the existing six-direction map. Distant known destinations require an adjacent first leg rather than invented pathfinding.

The original declaration and current step persist in conversation-batch metadata. Sheet rolls made while a compatible journey is waiting receive optional `phase7.journey` metadata: segment UUID, step, from/target hex and role. This does not change RNG, dice totals, Push damage, Willpower, gear or inventory. Resolution verifies campaign/character/run through the existing attachment service, creation time, scene/clock, exact segment/step/target and the expected character/skill. Unrelated checks and old unbound rolls cannot silently satisfy a new leg. Numeric prose never replaces saved UUID evidence.

A new direction before progress replaces the waiting leg and invalidates its old checks. After partial progress, a changed route retains the existing movement budget. Explicit cancellation or incompatible activity changes stop the pending journey; committed progress is not erased. Stopping after partial hiking records the existing quarter as spent, with no additional movement. There is no fractional clock model or new activity form.

Choose Push/Keep before attaching the result for resolution. A result already consumed by committed journey resolution cannot subsequently be pushed to rewrite that historical outcome; other saved-roll behavior remains unchanged.

## Rules and movement

The actual private fifth-printing Handbook, printed pp. 143–150, was inspected; the GM Guide encounter chapter (printed pp. 146–147) was also checked. Existing runtime source evidence is required. Original PDF files remain private and uncommitted.

- On foot, a uniform open route permits up to two entered hexes per quarter; difficult travel permits one. A specified adjacent destination can end the quarter early at that destination. Extra successes never increase distance. Crossing from difficult terrain is conservatively limited to one entered hex; no fractional mixed-terrain speed formula is invented.
- Each previously unvisited hex requires its own new Survival check. The first open-terrain hex can commit partial progress while the same quarter remains open; a second new hex needs its own bound navigation roll. Partial progress is recorded in existing history and cannot reset the budget. Visited hexes reuse the existing navigation exception.
- Everyone in this handoff hikes. One pathfinder and a different optional lookout may combine their role with hiking; lone travel is the printed exception. Ordinary hikers are not asked for unrelated Endurance checks.
- Keep Watch is optional. Official Scouting detects a threat; it is not a mandatory check to move. A submitted standing-watch result is retained and supplied to narration. Failure does not negate successful navigation or change distance. Success does not establish that the quarter was encounter-free.
- Failed navigation samples a D66 once in the same transaction and records the result. Quicksand, blocked terrain, lost and downpour stop further progress that quarter; fog reduces the allowance by one (zero progress in difficult terrain). Other mishaps allow the supported entry but can interrupt the leg for their printed consequence. Persistent-animal trouble permits continued movement. No new damage/injury/condition/resource automation is introduced.
- Unresolved mishap effects are explicit. Resolve them with ordinary conversation, sheets and the existing authorized Table GM operations. The Table GM may state **“The mishap is resolved”** to record that adjudication, with an audit receipt; this does not itself apply damage or grant recovery. Ordinary players cannot clear it. This narrow exception is not a routine per-journey approval stage.
- High Mountains, Iron Lock, unsupported water terrain, recorded waterways without a supported crossing, unknown terrain, missing calibration and off-map directions are rejected. Recorded active combat interrupts new hiking. Applicable travel house rules are not silently overridden by official defaults.

## Commit order and retry guarantees

1. Existing shared turn authentication/serialization accepts the player message.
2. Verify attached saved UUIDs. Resolve only the current explicit journey intent.
3. In one `BEGIN IMMEDIATE` transaction, validate source evidence, geometry, current scene and bound rolls; resolve navigation/mishap movement; write map position, quarter/calendar progress, exploration, compact route record, optional consequential Journal entry, audit and journey receipt. Synchronize only the owning turn's scene fingerprint.
4. Read the committed current/destination geography and call the normal narrator **once**. No paid planner or image call is added.
5. Persist narration and run the existing isolated knowledge/image savepoints.

A write failure rolls back position, time, route and receipt together. Each segment has a stable ID; the receipt tracks consumed roll IDs and entered prefix. Same operation replay returns existing work. Route geography and applicable-rule fingerprints are revalidated before consuming fresh checks. Reattaching consumed checks cannot move or spend time again. Repeating the identical completed declaration is treated as a replay; say **continue** or **another leg** for new travel. The existing turn lane serializes windows; a queued stale scene fails safely rather than consuming old checks.

If the provider fails after a valid commit, location/time/history remain committed and the error includes the factual transition notice. Ask for arrival narration again; this cannot repeat travel. Invalid narration explicitly claiming completed travel/time while a leg remains uncommitted is rejected with `journey_narration_conflict`, not displayed as successful travel. This targeted text guard supplements the authoritative receipt and prompt; it is not a general semantic verifier of all possible prose.

## Geography, privacy and images

`journeyMapContext` provides current terrain/region, at most six actual neighbors with directions/terrain/routes/waterways, relevant known location IDs/notes, current weather and calendar season. The destination is read again after the transaction. A missing authored description remains missing; terrain is never inferred from image pixels. Existing relevant world/memory context remains bounded.

Geography has no dedicated GM-only prose field. Unknown printed feature names are withheld from the narration map payload. Known locations retain their explicit Rumored/Discovered/Visited classification. Simplified **player map** labels likewise require recorded knowledge; the authorized GM map retains full structured features. This prevents entry alone from publishing a hidden site label. Original map artwork and coordinate definitions remain unchanged; the program cannot remove information already printed in the user's map artwork. Private memory/foundation fields remain subject to existing secrecy rules and do not become public Journal facts or captions merely because the party entered a hex.

After success, Phase 7.4 selection sees the actual new campaign hex/terrain. Manual choices and clearing retain their established scene scope and precedence; a new actual scene permits its own scenery. Mentioning an unvisited destination does not change the scene. Missing or inaccessible art cannot roll back travel. No artwork is generated.

## Travel history and significant Journal entries

Routine travel uses compact existing `journey.log` records: stable segment ID, actual start/entered route, date/quarter before/after, terrain and outcome. Partial entries update the same record when the segment completes. No new travel database or panel is created. Consequential mishaps get one factual Journal entry keyed by segment. Evidence-backed discoveries and decisions still use existing richer knowledge/Journal capture; routine AI summaries without discoveries, decisions, objectives or NPC significance are suppressed when the route is already recorded.

Up to four relevant prior routes are included for current-hex recall alongside existing ranked Journal retrieval. Restart and revisits preserve history. NPC claims about the henge remain claims; traversing a route never proves their theory.

## Validation

| Check | Result |
| --- | --- |
| `npm run test:phase7` | 217 passed, including 14 new journey tests |
| `npm run test:conversational-journey` | 14 passed on final journey code |
| `npm run test:retrieval-check` | 608 general + 289 actual original-PDF checks passed |
| `npm run test:conversational-journey:browser` | Passed; three messages/three controlled narration calls, actual API/UI, restart, retry, desktop/mobile access |
| `npm run test:living-world:browser` | Passed; NPC/Journal continuity, manual images/clear, actual terrain selection, rules/character preservation |
| `npm run test:chat-attachment:browser` | Passed; normal/pushed attachments, final successes/banes, text preservation, auth and retry without repeated mechanics |
| `npm run build` | Passed |
| `npm run typecheck` | Passed |
| Native Windows/live OpenAI/ongoing Thornmere | Not run; acceptance remains required |

Focused cases include the reported two-success unpushed Survival result with an attribute bane and no damage, two-success Scouting, wrong/old/missing checks, final pushed results, per-hex open-terrain progression, failed navigation D66 movement differences, failed watch, ambiguity/restrictions, cancellation, transaction rollback, simultaneous windows, changed geography, visibility and restart. No unresolved automated test failure remains.

 All tests use disposable synthetic profiles and controlled providers, never the live Windows sandbox. The new browser acceptance exercises the real Next.js app, normal composer and authenticated saved-roll attachment endpoint, movement/time, destination scenery, desktop/mobile access, restart and replay. It is not a native Windows or live OpenAI acceptance test.

## Windows Command Prompt update

1. **Ctrl+C** to stop the current application. In its existing working `ravenland` code folder, create a stopped backup outside the sandbox:

   ```bat
   npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-741" --quiesced
   ```

   Choose a new unused backup output folder if that one already exists. This backup is preservation, not an import prerequisite.
2. Download the commit ZIP linked in the completion message. Extract it into a new code folder. Rename the extracted repository folder to `Ravenland-741` so it contains `ravenland` directly. Keep the existing sandbox and old code folders intact.
3. Open **Command Prompt**, then run:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Ravenland-741\ravenland"
   node --version
   npm ci
   ```

   Node must be version 24 or newer. Copy your existing private `.env.local` into this new `ravenland` folder if you use that configuration file. Keep server-side provider credentials private. Preserve the existing map/image/sourcebook locations; configure absolute paths where an old code-relative path would otherwise point to the new folder.
4. Launch against the **same** existing sandbox:

   ```bat
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

5. Refresh with **Ctrl+F5** and reopen separate character-sheet windows. Verify existing characters, conversation, map, Image Library, recovered Rules Library and Journal. Do not run setup, clean-campaign creation, adoption, library recovery or sourcebook reimport for this update.

**Database preservation:** no SQL migration or new table. Only new conversation receipts/history and optional metadata on newly created dice are written by new actions. Old JSON remains valid. No historical messages are replayed and no prior campaign data is reset or converted.

## Live Thornmere acceptance — still required

Use the saved ongoing adventure, without resetting or starting another campaign. First check actual current hex and quarter in the application; do not infer them from the earlier GM prose. If it is still V09/Morning, the old narrated but uncommitted trip remains uncommitted. This update does not retroactively move it or bind its historical rolls.

Declare naturally: **“The party travels north. Grogahx leads the way, Rose keeps watch, and the others hike.”** The route must use the actual installed geography. For the audited V09 Dark Forest map, north is V07 and difficult travel uses one quarter. If your actual position/map differs, use that authoritative route instead.

Make the newly requested Survival check from Grogahx's sheet, finish Push/Keep, attach its saved result and send normally. Rose's saved Scouting may also be attached; it governs threat detection if relevant rather than making hiking possible. Check the actual map marker, quarter (Morning → Day in this example), route recall, destination terrain narration and eligible scenery. A failed navigation result must follow its recorded mishap rather than being presented as the successful example.

Ask where the party has traveled, then restart and confirm position/time/history/image persistence. Resend the same attached results and verify nothing advances again. Check a significant actual discovery gets its separate Journal account. Do not count manually copied Journal prose or controlled fixture text as live-provider acceptance.

## Limitations and deferred procedures

- This is bounded **daytime on-foot travel for the whole party**, not complete automation of mounted/water journeys, navigation in darkness, forced marches, split parties, fractional time or arbitrary multi-leg pathfinding. Those requests fail closed with a conversational explanation. Do not treat these as passed acceptance cases.
- Applicable house-rule conflicts, nonzero navigation weather modifiers and unverified crossings require their existing supported adjudication. Talent/WP substitutions are not automatically consumed by this handoff; ordinary saved checks remain the supported path. The handoff does not invent a generic speed or add a mandatory setup/review UI.
- D66 movement distinctions and interruption records are automated; injury, cold, attack and escape consequences remain existing sheet/Table GM responsibilities. The handoff cannot claim they were applied or resolved. It does not add a new random encounter sampler; actual active encounters interrupt movement, and new narrative threats belong at the committed location rather than retroactively undoing a completed leg.
- A conservative local command parser cannot recognize every paraphrase. It asks about unsupported/ambiguous routes rather than letting model prose authorize arbitrary state. Explicit natural party travel and role assignment examples are supported; no second provider call is used for extraction.
- Source evidence/configuration errors remain visible. The actual original PDF regression suite is separate from temporary path setup; working user libraries are never relocated or reimported to satisfy test fixtures.
- Native Windows installation, the live saved Thornmere state and real OpenAI narrative quality are unverified here. No paid API calls or live campaign modifications were authorized/performed.

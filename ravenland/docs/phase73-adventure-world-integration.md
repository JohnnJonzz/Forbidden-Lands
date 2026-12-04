# Phase 7.3 — Conversational adventure initialization

## Outcome

The existing Phase 7.2 conversation can now establish a persistent adventure at an actual map village. The Table GM says **“Can you start us on a new adventure, at a random village?”** and receives the normal GM response. Selection, generation, persistence and placement happen inside the application before that one narrative request. The scene header and existing map consume the committed campaign state.

There is no new planner, setup wizard, approval form, action queue, Quarter-Day gate or bookkeeping panel. Ordinary exploration and narration continue through the existing conversation. No migration or campaign recreation is required.

## Historical audit and disconnection

| Existing capability | Evidence and current code | Integration |
| --- | --- | --- |
| Canonical starting villages and names | `campaign-lifecycle.ts`, `starting_villages`, map checksum and printed village markers; naming/inheritance work in `4b559b6` | Reuse actual reviewed/printed village anchors and canonical names; random selection uses server cryptographic randomness over eligible map records. |
| Original village generator | `76a2b74`, `genesis/village.ts` | Reuse its original Guide extraction, D6/D66 rolls and four tables: size, age, ruler, problem. No copied sourcebook tables or generic substitute generator. |
| Campaign Genesis | `76a2b74`, `genesis/service.ts` and its foundation schema | The earlier proposals, review and confirmation UI remain outside this feature. Only the village-generation capability is reused. |
| Persistent map locations | `aba3770`, `lib/map/locations.ts`, `map/locations.ts`, map annotations and fog | Reuse the existing location schema/registry and stable IDs. The older interactive location service also appends Journal history and uses a generic campaign update, so the conversational operation writes the existing registry within its own validated Phase 7 transaction. |
| Simple party placement | `540d790`, `map/simple-position.ts` | Reuse verified hex lookup and party placement. The authorized request spends no time and initiates no journey procedure. |
| NPC/world actions | `world/dispatcher.ts`, `world/turn.ts`, combat NPC templates | Existing encounter actions rely on mechanical adjudication, timing and review boundaries. They remain disabled in Simplified AI GM mode. Village inhabitants are persistent fictional identities, without invented combat statistics. |
| Knowledge and continuity | `ai/memory.ts`, `gameplay/knowledge.ts`, saved shared conversation | Reuse approved GM-only location foundations and public location notes. The model receives bounded current/referenced locations and their relevant foundations, including named inhabitants after refresh/restart or a later named-NPC question. |

Phase 7.2 deliberately sent ordinary utterances directly to the shared storyteller. It supplied the current hex and adjacent map coordinates, but no supported conversation action created/placed settlements. Its prompt also reserved map changes for explicit controls. Consequently an invented village could exist in narration while the authoritative party stayed at V09. The older typed AI/world-action and Genesis paths were not connected to the shared conversation, and restoring their procedural UI would violate the clean-slate architecture.

No general adventure-site workflow was added. Existing Dungeon/Ruins/location records and map tools remain available; this integration covers the requested village/existing-village/wilderness initialization capabilities.

## Authoritative action pathway

`/api/gameplay/conversation` → existing shared conversation/ordered GM turn → `world-initialization.ts` → existing map, village generator, location registry, knowledge and Phase 7 stores → normal shared narrator.

The command recognizer accepts explicit routine starts/placements and village introductions, including the exact reported prompt. Proposals, quoted examples, hypothetical questions and ordinary walking/narration remain conversation. An ordinary player cannot turn a story request into an administrative placement. The authenticated actor must have campaign/character access and the actual Table GM role; the profile must be the exact isolated, enrolled Simplified AI GM campaign and its run must still be current.

The transaction:

1. Checks request identity, run, turn lease and any existing operation receipt.
2. Selects a real supported land hex. Village starts use existing reviewed/printed village anchors; existing recorded villages retain their identity. An explicit new village excludes recorded village anchors. Wilderness uses real land without printed sites or recorded villages. Selection records the candidate count, selected index and map source/checksum; it prefers a different hex when candidates exist elsewhere.
3. For an unestablished village, invokes the existing original-Guide generator. Missing, ambiguous or unreliable source evidence refuses the operation; it does not generate substitute official results.
4. Saves a stable location and its official generated characteristics. Creative names, inhabitants and a landmark are explicitly identified as campaign fiction. An existing canonical village name is preserved. The village's private ruler/problem results and inhabitants' stable IDs use existing GM-only knowledge, approved automatically under this authorized creation request. Public notes contain the creative inhabitants/landmark, not private table passages or concealed problems.
5. Places the party through the existing map-placement helper when requested, updates the current location name/terrain and arrival exploration, and preserves the clock. An introduction without movement is `Rumored`; it changes neither party position nor exploration.
6. Saves the existing `phase72_commands` receipt and `phase72_audit` event, writes the campaign through the existing stationary transaction service, and updates only the owning GM turn's scene guard before commit. No new persistent record type or SQL migration is introduced.

The caller then rebuilds current context and makes its normal **single** provider request. `worldTransition.status=committed` and the actual settlement/hex/terrain/movement status tell the model what succeeded. The narrator does not choose or write SQLite paths, change the clock, grant inventory or resolve character mechanics. Its opening instructions call for a distinctive place, one or two inhabitants, a situation already in motion, a concrete hook and meaningful freedom to act. Private foundations inform the GM without becoming a dump of hidden source text into shared narration.

Date, quarter, elapsed time, weather, starting conditions, characters, portraits, inventory, resources, dice, conditions, injuries, campsites and existing Journal entries are preserved. Ordinary conversation still follows the Phase 7.2 route. There is no new automatic needs, injury, travel or completion controller.

## Failures, retries and persistence

A location/knowledge/audit write failure rolls back the entire world operation before any success narration is requested. Permission or source failures similarly produce an explicit error without a narrative success response.

Placement commits **before** the narrative request. If the provider subsequently fails, the application accurately reports the already committed location followed by the actual narration error, refreshes current state, and saves that application error instead of disguising it as GM prose. Retrying the same operation reuses its receipt and response. The browser retains the request ID for an already committed placement with a provider error; clicking Tell the GM again cannot silently create another village or issue another paid request. Once provider configuration is repaired, a natural follow-up such as “Continue the scene at our current village” asks for narration without repeating placement.

Concurrent same-ID requests share one creation and one model request. A later unrelated scene change still rejects late narration. A new, genuinely separate start request is a new authorized action, with reuse of existing settlement identities at chosen anchors. Refresh and server restart do not roll or initialize anything by themselves.

Locations stay in `Session.locations`; public map annotations and the existing scene header read the same campaign/registry. Foundation facts stay in the existing knowledge store; the original generator rolls/citations are also retained in the private audit. Routine creation does not require manually approving a memory or transcribing a Journal entry.

## Validation and limits

- Focused service tests use the original supplied fifth-printing Guide through actual upload/indexing and the preserved generator. They check the exact conversation, provider context after commit, four recorded table results/citations, stable location/NPC identity, reuse, restart, current and later named-NPC recall, wilderness, offscreen introduction, permissions, source failure, invalid runs, transaction rollback, concurrent retries, stale-scene rejection and explicit provider failure.
- The headless Chromium acceptance run uses a **read-only copy of the installed Ravenland geography/calibration**, the existing four synthetic test characters, original indexed Handbook/Guide, an assigned remote Table GM, an existing portrait and an existing curated reference. It submits the exact prompt from the normal conversation, verifies the header/map marker and persisted location, talks to a remembered inhabitant, refreshes/restarts, checks duplicate retry and all alternate starts, and opens the retained Rules Library. Sourcebooks, curated rows, map geography, images and character sheets are compared for preservation.
- Provider transport in these tests is controlled. It traverses the actual OpenAI SDK request path and verifies committed state before returning a concrete opening. Its scene is a fixture, not evidence of live model creativity. A forced provider outage also tests visible honest error handling and duplicate-free retry.
- The original-PDF retrieval suite is run separately because GM context selection changed. No sourcebooks, extracted bodies, private databases or source-body snapshots are committed.
- Native Windows execution and genuine live OpenAI narration are not claimed. No paid API calls are made without authorization. Live story quality still requires the configured provider on the user's installation. The installed map must contain suitable verified village anchors and supported land terrain; unavailable map/source evidence fails explicitly rather than inventing coordinates or official tables.

Developer commands (private originals are required by the fixture README):

```bash
npm run test:world-initialization
npm run test:phase7
RAVENLAND_REAL_SOURCEBOOK_DIR=/path/to/private-originals npm run test:retrieval-check
RAVENLAND_REAL_MAP_DATABASE=/path/to/existing-profile/campaign.sqlite npm run test:world-initialization:browser
npm run typecheck
npm run build
```

The optional map database is opened read-only and copied into a disposable test profile. Do not point test output or a server at the real Ravenland Mysteries campaign. No live profile is converted or reset by the tests.

## Windows ZIP installation and existing-profile activation

1. Stop the current development server with **Ctrl+C**. Keep the existing sandbox, sourcebooks, images, map PNG, recovered curated library, private configuration and earlier complete backup. Do not replace the sandbox database, rerun campaign creation, or re-import the Rules Library.
2. Download the fixed commit's ZIP linked in the completion message and **Extract All** into a new code folder. Use Node.js 24 or newer. Open PowerShell in that folder's `ravenland` directory.
3. Privately copy your existing `.env.local` if needed. Preserve working server-side AI credentials/model settings and the existing map image path. If `RAVENLAND_MAP_PATH` is relative to the old code folder, change it to the absolute path of the same existing PNG; keep its matching calibration and database geography. The code ZIP is not a backup of private assets.
4. Install and launch against the **same** sandbox:

```powershell
npm ci
npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
```

No adoption/migration or new campaign command is needed. Hard-refresh the printed play URL and reopen old character windows. The recovered documents and portrait assignments remain in their existing profile storage.

5. As the authorized Table GM, enter:

> Can you start us on a new adventure, at a random village?

Check that the opening names the same village/hex as **Current Scene** and **Map**, introduces an actionable situation, and leaves date/quarter and sheets unchanged. Ask a natural follow-up referring to a named inhabitant and a generated detail. Refresh, then stop/restart the same command and confirm continuity.

Additional natural requests:

- “Start us at an existing village called [the actual recorded village name].”
- “Start us in random wilderness.”
- “Introduce a new village without moving the party.”

The last request records a rumored settlement while the current scene remains where the party is. Missing or ambiguous original Guide indexing is reported honestly; use the existing Rules Library to inspect that source. Successful prior recovery does not need to be repeated. No player/GM approval form is part of routine initialization.

Final results: **193/193 Phase 7 tests**, **6/6 focused world-initialization tests**, **608/608 general checks**, **289/289 original-PDF checks**, the real-map Chromium acceptance flow, **production build** and **TypeScript typecheck** passed. The final browser run made five successful controlled narrative requests and one deliberately failed controlled request; a retry of the failed committed operation made no additional provider call and no additional placement. Live OpenAI storytelling remains unverified; no paid call was made. All mutation tests used disposable profiles, and the existing cloud sandbox/legacy campaigns were not modified.

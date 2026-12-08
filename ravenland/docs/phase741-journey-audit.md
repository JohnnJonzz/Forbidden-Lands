# Phase 7.4.1 — Architecture and rules audit

Completed before implementation, starting from `5635452` on `feature/phase-7-narrative-gm`. Private Windows Thornmere data is unavailable; inspected the existing cloud profile read-only, not a reconstruction of the player's current scene.

## Reuse and confirmed gap

- `shared-play.ts:sharedConverse` resolves attached UUIDs, builds context, calls the provider, then saves narration/knowledge/images. Phase 7.2 deliberately disables legacy activity execution. No conversation journey transaction exists. This explains narrated travel without movement/time.
- `campaigns.public_state` contains authoritative `campaign.hex/date/quarter/terrain/location`; `calendarState.elapsedQuarters` anchors the unified calendar. `writeStationarySession` validates and revision-checks writes inside transactions. Its name does not forbid application-owned world changes: existing `world-initialization.ts` and `simple-actions.ts` use it for those.
- Reuse `placeSimpleParty` inside a validated transaction and `advanceQuarter` with the configured calendar. Reuse `synchronizeOwnedWorldScene` to update the owning serialized GM turn's scene fingerprint after its own world change; do not relax stale-scene checks.
- `orderedTurn` persists shared turn IDs, serializes campaign requests and protects leased responses. Existing `phase7_shared_batches.packet_json` can hold a small declaration/receipt without a new workflow table. Existing message/history and Journal structures suffice for route records.
- `SqliteMapStore` reads `geography_hexes.public_data`, directed `geography_edges`, calibration and feature catalog. `directionBetween` uses doubled row plus column parity: same-column decreasing row is north; diagonal edges use the established stagger. Coordinate labels are not arithmetic row numbers. The actual V09 north edge is V07, not an invented V08.
- Read-only cloud map: 1,022 hexes; Plains, Forest, Dark Forest, Hills, Mountains, High Mountains, Quagmire, Marshlands, Lake, Ocean, Ruins and one unknown. V09 is Dark Forest/Dankwood. Six authoritative neighbors are U08/U10/V07/V11/W08/W10. Existing map calibration is flat, odd-column stagger, verified. Keep all geometry and imagery unchanged.
- `GeoHex` stores terrain, region, printedFeatures, waterways and routes. It has no dedicated prose description or hidden-site/GM-note visibility fields. `Session.locations` has stable IDs, notes and Rumored/Discovered/Visited states. GM-only foundation knowledge and campaign memories are separate. Do not invent unavailable map prose or treat raw feature names as discovered sites.
- Existing prompt map context: full current raw hex, adjacent IDs only. Other context supplies campaign location, weather/calendar, recent conversation, relevant memories/Journal and Phase 7.3 foundations. Adjacent terrain/routes/descriptions and a committed destination receipt are missing. Raw current feature exposure needs narrowing, not expansion of secrets.
- `chat-rolls.ts` verifies UUID, campaign, character access and test run. It returns original/final results; dice cards also have creation time and optional phase7 clock. Reuse verification, add declaration-time/scene and consumed-roll binding. Never mutate dice consequences during travel.
- `travel-rules.ts`, `expedition.ts` supply original-source evidence verification, house-rule detection, movement classes, visited exceptions and rates. Old route/controller UI and legacy completion queues must not be invoked. `living-visuals.ts` already reads actual current terrain; invoke after committed movement. Existing Journal capture is optional provider metadata: authoritative route history must not depend on it.

## Source verification

Read the actual fifth-printing Player's Handbook privately (printed pp. 143–150); retain the existing indexed-source verifier and precedence. No licensed text is committed. The actual PDFs exist in attachments; temporary fixture symlinks were restored separately without touching any working library.

- Four quarters, Morning/Day/Evening/Night. Everyone hikes; one pathfinder and a different lookout can combine their role with hiking. A lone traveler is the exception. Routine hiking needs no unrelated Endurance roll.
- Ordinary foot movement: up to two open hexes or one difficult hex per quarter; mounted open movement up to three. Extra Survival successes do not grant extra hexes. Third/fourth hiking quarters need forced-march procedures; darkness has seasonal navigation and individual footing checks.
- Survival is per new hex. Previously visited hexes waive that navigation check. Success enters normally; failure calls for D66 mishap, not a universal zero-movement result. The table includes zero-progress mishaps, a one-hex fog reduction, and injuries/threats requiring further procedures. Never infer an injury has been resolved merely from prose.
- Keep Watch is optional. Scouting detects an actual threat (success normally gives warning, failure close contact); it is not a mandatory general hiking check and does not determine travel distance. An attached standing-watch roll may be retained for a threat without blocking routine progress.
- High Mountains and Iron Lock block ordinary movement. Rivers require a represented crossing or its actual water procedure. Water terrain needs a boat/swimming capability, not assumed hiking. Mixed terrain, mounts, forced marches, night travel and house rules require established supporting facts, not invented numeric allowances.
- Encounter frequency is a GM guideline, not a guaranteed encounter each quarter. Do not promise an encounter-free day from a Scouting success; current recorded interruptions must be respected.

## Intended implementation boundary

Use a conservative local declaration parser against actual party/map records, not a second paid planning call. Persist minimal intent and verified per-step receipts in existing conversation batches. Commit position/calendar/history atomically before the one narration request. Missing/ambiguous/unsupported rules yield a concise conversational clarification with unchanged state. Handle supported mishap movement explicitly and retain unresolved mechanical consequences rather than applying damage/conditions outside the simplified model. Report limitations in the final implementation report; native Windows/live-provider acceptance remains separate.

Implementation results, preservation statement, supported scope, regression evidence and Windows instructions: [journey handoff report](phase741-conversational-journey.md).

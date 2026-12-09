# Phase 7.4.2 — Preimplementation geographic audit

Read-only audit against `1fd76d1`, before implementation, on `feature/phase-7-narrative-gm`. The Windows Q32 acceptance is user-reported; the cloud database is not the player's current Windows save.

## Authoritative records and existing services

- `campaigns.public_state.campaign` owns current hex, date, quarter, location and displayed weather. `journeyAuthority` supplies committed prefix, pending target, remaining capacity and already verified talent results. Conversation coordinates never move the party.
- `SqliteMapStore` reads imported `geography_hexes` and directed `geography_edges`. `directionBetween` uses stored columns and doubled rows/column parity. Adjacency must come from edges, never label subtraction. Current map has 1,022 records and eleven hexes with recorded routes. Q32 is **Forest**, region unrecorded, Q34/Q36 are Plains. Q32 edges are P31/P33/Q30/Q34/R31/R33. East/west are sides containing two diagonal exits, not invented direct neighbors.
- `GeoHex` has coordinate, column, row, terrain, optional region, printedFeatures, waterways and routes. It has no sightline, bridge verification, precise shoreline polygon, prose-description or hidden-note field. Water/land adjacency can be described as derived shoreline geography, never as a verified crossing.
- Existing `journeyMapContext` sends current/adjacent terrain and known location notes only. It lacks radius-two/three context, integrated route/visit history, compact associations, and explicit public-versus-private geographic projections.
- `Session.locations` has stable IDs, canonical references and Rumored/Discovered/Visited status, with public notes. There is no GM-only location status there. `Session.discoveries` stores map annotations. Hidden sites/entrances and private associations instead belong to GM-only `campaign_memories` or unknown imported map features. A memory/prose mention is not a map discovery.
- `SqliteMemoryRepository.list(false)` excludes private records and preserves knowledgeKind; approved/corrected public geographic records are campaign knowledge, rumors remain uncertain. Unlocated memories must not gain a coordinate by inference. `knowledgeContext` already ranks public Journal/memory; `worldContext` contains separately labeled private foundations for established settlements, and `visualContext` has private NPC continuity. Reuse those systems, but filter cross-references to unrevealed geographic identifiers before narration.
- Existing NPC home/site associations are memory `hexIds`/`npcIds`, plus Phase 7.3 inhabitants linked through foundation `source.record` and stable UUIDs. These identify recorded associations, not proof an NPC is currently present. Do not invent home coordinates for an unlocated NPC.
- `journey.log` supplies actual movement/clock history. Existing visited-location and exploration sets support familiarity. Charted/explored terrain is not the same as a discovered site.
- `captureKnowledge` currently auto-approves new narrative Location identities and attaches the current hex. That can accidentally promote a model-created landmark. Keep NPC continuity, but require an existing authoritative location/discovery record before automatic site promotion; unknown narrative leads remain proposed/unlocated accounts.
- Player map labels already restrict unknown printed names in simplified mode. Images use campaign membership, existing public identities and actual terrain, but an unrevealed site name embedded in an otherwise generic asset label also needs filtering. Scene captions must remain public.

## Weather and encounter readiness

`environment.weather/currentWeatherId/weatherStatus` holds persistent weather receipts, provenance, modifiers and protocol state; `campaign.weather` is the legacy display fallback. `currentWeather` is read-only; `environment`, `establishWeather` and `saveWeather` may mutate and must not be invoked by a snapshot. The existing reviewed hex-flower and Night-to-Morning transition remain future Phase 7.4.3 integration points.

Original terrain encounters remain in the private indexed GM Guide; `generateVillage` is unrelated. `expeditionEncounters` connects existing combat records to legacy journey entries; conversational travel checks actual active combat but has no new sampler. A future encounter adapter should consume committed snapshot/quarter/weather/route plus existing combat history, with its own stable journey/quarter receipt. No rolls or encounter creation in this phase.

## Design decisions

Use one read-only bounded BFS service over actual edges, default radius two and maximum three, with deterministic order and a hard model-payload budget. Preserve existing mapContext.current/adjacent compatibility. Public projection separates local map facts, known/rumored records and visit history. An explicitly authorized Table GM projection can inspect private site records; those records are not added to normal narration. Apply a server-side identifier/access boundary to existing context cross-references, output metadata and image eligibility rather than relying only on a spoiler instruction.

Do not create a map/location table, new UI, discovery queue, planner, weather generator or encounter engine. Keep the accepted talent/navigation/clock path intact. Missing geography, region, river borders, descriptions or rumor coordinates remain unknown. Restore only temporary PDF fixture symlinks for validation; do not relocate or reindex a working campaign library.

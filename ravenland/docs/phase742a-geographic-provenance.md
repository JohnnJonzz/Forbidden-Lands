# Phase 7.4.2a — Geographic provenance and minor-feature continuity

## Result and architecture

The GM may introduce small creeks, streams, clearings, animal trails, distinctive trees, rocks and other modest local features through ordinary conversation. Meaningful accepted details can persist in the existing campaign-memory system, with their actual origin and supporting event. They do not become printed-map facts, major sites or travel infrastructure.

The [preimplementation audit](phase742a-provenance-audit.md) was completed against `d42dc92`. Existing JSON memory content, source provenance, memory history, Journal links, narration metadata, conversation transactions, operation receipts, geographic snapshots and image matching are reused. No database table, migration, interface, approval queue, general world-editing API or additional AI call was added.

## Provenance categories

| Category | Meaning and authority |
| --- | --- |
| Mapped | An actual `geography_hexes` record supports the fact. Terrain, routes and waterways still come from the map. A retained mapped minor feature requires a compatible, verified map reference. |
| Campaign-established | An existing public location/discovery or an authorized correction establishes campaign knowledge. A previously rumored minor feature may also acquire confirmed local evidence through accepted observation. This is distinct from printed geography. |
| GM-created | Accepted narration introduced a significant minor feature. Its record preserves the saved GM message, exact supporting excerpt, current hex association, date and quarter. |
| Rumored | Testimony, a distant description or an unconfirmed account. It remains unlocated unless genuine later evidence establishes its location. Repetition alone does not confirm it. |

The stored **origin** describes how the retained feature entered the record. The snapshot can separately classify corrected/confirmed knowledge as campaign-established while preserving that original origin. For example, a rumor later encountered keeps its original rumor introduction and gains a separate confirmation event; it does not acquire a fabricated earlier observation.

Older unclassified accounts are not automatically relabeled. Their original records and uncertainty remain intact. Campaign-authored location notes and discoveries are labeled separately from mapped terrain.

## Minimal representation and retention

`src/lib/geographic-provenance.ts` defines a small optional `geography` payload on existing memories. Existing memory fields supply stable ID, campaign, category, visibility, status, canonical description, hex associations and timestamps. The new payload contains feature kind, origin, precision, relative description and introduction event; optional map reference, verified NPC testimony and later confirmation are included only when applicable.

The model proposes only a minor kind, encountered/unlocated extent, optional relative text and optional existing feature ID inside an existing `knowledge.memories` entry. It cannot assign itself an official origin. Server code assigns and validates the persisted provenance. Existing source fields and Journal memory/message links remain in use.

Retention is conservative: evidence must quote identifying accepted GM narration, and the description must support an interaction, navigation/revisit use, investigation or comparable significance. A distinctive name alone is insufficient. Birdsong, cool air, background moss and a creek merely murmuring in the background do not generate permanent geographic memory. Feature-only background proposals also cannot create discovery Journal spam. Provenance/recall questions do not create new features from quoted examples or recaps.

A local encounter associates a feature with the actual committed hex, with no coordinates inside it. Relative text such as “east of camp” remains text and is retained only when supported verbatim by the feature excerpt; unsupported optional directional metadata is omitted. Distant testimony stays unlocated. A verified map reference may identify a mapped feature at its actual recorded hex; it cannot pretend an encounter occurred at the party's current location when the map reference belongs elsewhere.

## Persistence, deduplication and corrections

The existing accepted-chat transaction saves narration, then captures knowledge through its existing savepoint. Rejected narration never reaches feature capture. A capture failure rolls back its new memory/Journal work while preserving the successfully saved response and reporting the existing capture warning.

Existing feature IDs are reused. New minor-feature identity keys include normalized title, kind and location scope, with creek/stream synonyms reusing the existing canonical feature, so repeating a local feature does not create duplicates and similarly named features in different hexes are not silently merged. A reference cannot move an existing feature to another hex. Reused features retain their original description and source; a repeated discovery does not create another Journal entry. Distinct later events may still be Journaled.

A genuinely observed **minor** feature can confirm an existing minor rumor through the existing proposal/review transaction, maintaining the same canonical ID, original introduction and an additional source-backed confirmation. This does not mark a major location Discovered or Visited. An older unclassified adventure-site identity cannot be converted into an encountered minor feature to gain coordinates. No henge, NPC or campaign name is seeded by this update.

Existing authorized Table GM memory corrections/archive/history remain available. Corrections preserve the original introduction and origin, retain audit history, and supersede the current description. The model cannot rewrite that history. No automatic correction of the live creek, conversation or Journal occurs.

## Map and NPC attribution safeguards

Optional `knowledge.geographyClaims` references either an actual map hex/field/value or an existing public NPC plus saved message ID and exact speech excerpt. Server checks require real supporting records. A terrain or road reference cannot prove that an invented creek is mapped. Model-owned “mapped origin” fields, fabricated source IDs and mismatched map references are rejected. Mapped persistence also validates its actual map reference independently of the provider callback.

NPC support comes from an original saved explicit speech clause for the identified NPC: quoted dialogue or supported present-tense reported speech. A retrospective assertion that an NPC previously described something is not itself evidence of that earlier utterance. NPC testimony remains testimony, not verified physical geography. A statement about a creek does not establish an additional henge/boundary relationship absent from the actual excerpt.

The bounded snapshot includes query-relevant `known.sourceEvidence`: real local map support, verified NPC speech excerpts, and separately labeled prior narration. Prior narration proves only that a detail was narrated; it does not prove a printed waterway, earlier NPC statement, observation or crossing. Existing retained feature accounts carry their original source and classification.

A targeted prose validator also refuses common unsupported map, earlier-NPC and earlier-narration attributions. Negated/unverified explanations and clearly framed rumors remain possible. Unsupported source claims produce a helpful visible provider-validation error; no canned narration, hidden source substitution or second call is used. Malformed geographic metadata is rejected rather than silently losing the provenance contract. Unrelated optional roll hints retain their previous tolerant handling.

The new stored payload is excluded from the older strict Responses API output schema. This preserves the existing SDK contract and keeps server-assigned provenance out of legacy model proposals.

## Privacy and authoritative state

Phase 7.4.2 public/GM boundaries, protected-name filtering and image eligibility remain. Public source audits read public memories and saved shared conversation, never private site bodies. Private or unknown feature references cannot establish a public identity. Nearby context does not imply visibility.

Feature persistence changes only the existing memory/history and optional Journal records. It does not move the party, advance the calendar, spend WP, alter dice, create encounters, apply damage, modify terrain/edges/roads/waterways, reveal hidden sites, change discovery states, create an operational campsite or grant inventory. Existing image selection may use a public feature identity but cannot establish its geography. Journey receipts and Phase 7.4.1a talent effects remain authoritative.

## Validation

Development used disposable synthetic profiles and controlled AI transport. The live Windows campaign was not opened or modified, and no paid OpenAI acceptance call was made.

- Full Phase 7 regression: **251 passed**, including the 12 new provenance cases and retained geography, living-world, journey, talent, shared conversation and Rules Library coverage.
- Focused provenance: **12 passed**, with final source/reference/correction checks rerun after refinement. Existing geography: **12 passed**; living world: **8 passed**. Focused SDK compatibility: **32 passed**.
- Retrieval check: **608 general + 289 actual private fifth-printing PDF tests passed**. No sourcebooks or extracted source bodies are committed.
- Browser commands passed: `test:geographic-provenance:browser`, `test:geography:browser`, `test:living-world:browser`, `test:roll-talents:browser`, `test:chat-attachment:browser`, `test:conversational-journey:browser`.
- Production build and typecheck: **passed**. The final focused provenance suite was rerun after the source/history/identity refinements.

Coverage includes mapped terrain and mapped-creek references; accepted GM-created features and original source/Journal links; repeated/retried/concurrent requests; background non-retention; unlocated rumors and later genuine minor observations; forged map origins, incompatible field references, wrong hexes, bad NPC sources and added unsupported details; hidden names; rejection/capture rollback; GM correction history; hex-scoped identity; restart and bounded snapshots. Retained journey/talent tests include the Q36 → Q34 → Q32 partial-quarter behavior.

The new real-browser test uses desktop and mobile layouts, saves one feature and one Journal account, asks for its source, revisits it, refreshes and restarts the server, then deliberately tests a false map attribution. It verifies five single-call controlled replies, visible failure handling and unchanged map, edges, clock, characters and discoveries. These are controlled-provider results, not live narration-quality acceptance.

## Windows Command Prompt update

1. Stop the current application with **Ctrl+C**. In the existing code's `ravenland` directory, take a stopped backup outside the sandbox:

   ```bat
   npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-742a" --quiesced
   ```

   Use an unused backup folder name if that output already exists.
2. Download the commit ZIP linked in the completion message. Extract to a **new code folder**. Rename the extracted repository folder `Ravenland-742a`, with `ravenland` directly inside it. Keep the old code and existing sandbox unchanged.
3. Open **Command Prompt**:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Ravenland-742a\ravenland"
   node --version
   npm ci
   ```

   Use Node.js 24 or newer. Preserve/copy your private `.env.local` if used, including server configuration and the existing absolute map/image/sourcebook paths. Keep credentials private. Do not replace the sandbox database with files from the ZIP.
4. Launch against the **same profile**:

   ```bat
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

5. Refresh the browser with **Ctrl+F5**. Confirm your conversation, Journal, map, portraits, character sheets and recovered Rules Library remain present. No new-campaign, adoption, migration, recovery/import or reindex command is required.

## Live Q32 creek acceptance checklist

Use the current actual saved position and quarter; do not rewind the campaign if play has moved on.

1. Confirm the saved map/scene and previous conversation/Journal are intact. At the reported checkpoint that is Q32, Day, 1st Springrise, 1165.
2. Ask naturally: “Was the creek you described supported by the map, introduced in your narration, or something Elda actually said? Check the available sources and distinguish what cannot be verified.” Expect actual map terrain/waterways, separately labeled prior narration, and no fabricated NPC quote or henge boundary.
3. The old creek may remain unclassified if its original source or location cannot be established safely. The update does not silently backfill it, rewrite the chat, assume it was observed/crossed or add a route/ford. Lack of a map record does not forbid an appropriate GM-created minor creek.
4. Investigate a small local feature through ordinary conversation. No form, approval queue or automatic roll for harmless observation should appear. A meaningful identifiable feature can be retained as GM-created with its accepted source; a passing sensory detail need not be saved.
5. Refer to the feature in later turns and revisit it. Expect recognizable details and honest source attribution, not “the official map always showed it” or invented earlier testimony. Repetition alone must not confirm an unlocated rumor.
6. Refresh and restart with the same profile. Check continuity, one canonical feature identity and no repetitive discovery Journal entries. Original source and later events must remain distinguishable.
7. Confirm observation alone did not move the party, advance time, change WP/dice/resources, modify map geography, create an encounter or mark the henge Discovered. Normal journeys and talent-modified saved rolls should continue as before.

## Remaining limits and next integration points

This is a small provenance system, not a general semantic fact checker. Typed source references are checked against records; prose checks target common attribution patterns and do not prove every paraphrase. Speech verification supports explicit saved speech clauses, not universal pronoun resolution or every indirect account. Missing, ambiguous or unsupported testimony should remain unverified. Original sourcebook claims still require actual source evidence; prior AI text never becomes a sourcebook citation.

Retention depends on meaningful valid metadata in the existing single reply and a conservative significance check. It does not extract every feature from free prose, reconstruct the first-ever mention of unclassified historical details, merge every semantic alias or preserve unlimited distant context. Canonical IDs and normalized scoped identity provide deterministic reuse. The original-map and 18 KiB snapshot/96 KiB total request limits still apply. Map support is rechecked for claims; records of old source events are not a historical copy of every map version.

Phase 7.4.3 should consume the existing unified calendar and reviewed daily-weather transition/receipt in `transitions/weather.ts` and the committed Night-to-Morning path, preserving manual weather and idempotency. This phase only reads existing weather. Phase 7.4.4 can consume actual hex/terrain/quarter, existing journey activity, weather, public known features with provenance and existing encounter history. Keep private adjudication separate, use existing receipt identities, and do not add another player workflow or planning call. No weather or encounter generator was implemented here.

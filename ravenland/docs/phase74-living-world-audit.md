# Phase 7.4 — Preimplementation architectural audit

Audit completed before implementation changes, starting from `6419ea6` on `feature/phase-7-narrative-gm`.

| Area | Existing implementation | Finding / intended reuse |
| --- | --- | --- |
| Narration | `gameplay/conversation.ts` → `shared-play.ts` → `shared-provider.ts`; `gm-turns.ts` serializes and persists turns | Keep one existing SDK request. Improve guidance/context, retaining scene guards and explicit provider errors. |
| Campaign and conversation | `campaigns.public_state`, `Session.messages`, stationary transactional writes | Keep existing state and conversation storage; no reset, conversion or replacement. |
| NPC identity | NPC-category `campaign_memories` have stable IDs; Phase 7.3 village foundations contain stable inhabitant IDs | Reuse these IDs. Personality, motivation, claims and uncertainty belong in existing memory summaries and Journal evidence, not a duplicate NPC database. |
| Locations/map | `Session.locations`, `geography_hexes`, existing map annotations and `map/simple-position.ts` | Use authoritative current hex/terrain and existing location IDs. Mentions/proposals never change the map. Preserve existing authorized controls/initialization; no new travel controller. |
| Images | `image_assets`: hash, dimensions, creation date; `campaign_images`: campaign membership, name, category | No persisted tags/descriptions/original filename field exists. Match existing descriptive names/categories conservatively; omit ambiguous assets rather than invent metadata or overwrite the library. |
| Visual display | `Message.sceneImageId`, normal chat image renderer; explicit `scene` operation in `shared-play.ts`; PC portrait service from 7.2.2 | Reuse display and hashed asset URLs. Existing selection is any of first 30 Terrain/Location/Scene entries; NPCs are excluded. Add bounded matching and association provenance to existing message JSON; retain manual control. |
| Journal | `Session.journal`, `knowledge.ts: captureKnowledgeSafely/captureKnowledge`, Daily Chronicle and existing Journal views | Automatic significant-event capture already exists, with evidence checks, visibility and savepoint recovery. Exact title/text/date dedup misses paraphrases. Improve this; do not add a second Journal or require approval. |
| Recall | `knowledgeContext` ranks six relevant Journal entries and public canon; `gmContext` also includes recent conversation/Journal; `worldContext` supplies generated foundations | Add current scene/participants to ranking and avoid redundant recent-Journal duplication in the prompt. Preserve claims versus facts and corrected canon. |
| Rules | `sourcebooks/shared-gm.ts`, existing bounded retrieval/planner and original-source citations | Preserve; validate with original-PDF regression checks because context selection changes. |
| Dice | `chat-rolls.ts` resolves saved UUIDs and supplies original/final authoritative results to the same narrator | Preserve unchanged rolling/Push and no-reapplication policy; use the resolved successes to guide useful discoveries. |
| Failure safety | Provider failure saves explicit service error; knowledge capture uses a savepoint | Image/continuity failures must similarly preserve successful narration. No fictional Journal events or associations on failed narration. |

## Implementation boundaries decided by the audit

- No new SQL tables or migrations. Existing memory and Journal records suffice. Optional validated visual metadata on existing messages will store subject ID, kind, scene key and automatic/manual origin; existing `sceneImageId` remains the rendering field.
- Use only assets joined to the active campaign and actually present in private storage. Never infer campaign facts from filenames or expose asset names as captions. Selection uses a small local shortlist and optional constrained metadata in the existing narrative response.
- Stable existing association wins; explicit manual selection/removal overrides automatic selection. Suppress repeated image insertion within an unchanged scene. Unique sites need a specific match; generic terrain must not become their canonical illustration.
- Extend existing significant-event capture and local recall; keep speculative accounts labeled. New evidence-backed NPC identities may become usable without approval, while locked/manual/corrected canon stays protected.
- Narration improvements are prompt/context invariants, not proof of human-quality live storytelling. No paid image generation or extra model call will be introduced.

The Elda/Thornmere examples are acceptance fixtures only. Implementation must read actual saved campaign records and must never seed those examples into a live sandbox.

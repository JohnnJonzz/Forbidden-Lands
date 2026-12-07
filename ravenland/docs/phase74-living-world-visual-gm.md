# Phase 7.4 — Living World & Visual GM

## Audit and implementation

The [architectural audit](phase74-living-world-audit.md) was completed before implementation against `6419ea6`. It found that the existing conversation, campaign memories, Journal, stable NPC/location IDs, image library and chat image renderer were sufficient. This implementation extends those systems rather than introducing another gameplay workflow.

The normal conversation still makes one narration-provider request. The system prompt now asks for concrete discoveries proportional to saved roll outcomes, distinct NPC motivations and knowledge limits, responsive dialogue and natural scene endings. Existing authoritative original/final pushed roll context remains intact. Prose cannot apply clock, inventory, injury or map changes.

`living-visuals.ts` builds a bounded shortlist from campaign-owned images with files present in private storage. It uses existing descriptive image names/categories, existing public NPC/location identities and the authoritative map terrain. The optional selection is returned with the same narrative response. Raw asset names and paths are not presented as fictional facts or captions. Generated village inhabitants reuse Phase 7.3 UUIDs; NPC memories reuse their existing IDs. Private intentions remain internal context.

Matching is conservative: portraits require compatible identifiable features or a specific name; unique sites need a specific site match; scenery follows actual current terrain. Merely mentioning another hex does not move the party or select that hex's scenery. Missing, ambiguous, foreign-campaign or unavailable assets do not interrupt narration. No image generation or extra AI request is added.

Optional validated metadata on existing messages stores the subject, image association, scene and automatic/manual origin. A stable association is reused across subsequent appearances and restart. Repeated insertion in the same scene is suppressed. Existing Table GM **Show scene** selection takes precedence; **Clear scene image** provides explicit removal. Legacy manual scene choices are recognized without rewriting historical messages. Existing PC portrait assignment is unchanged. Phase 7 image-list and file reads enforce existing profile/campaign access.

`knowledge.ts` and `living-continuity.ts` improve existing automatic significant-event capture and bounded Journal recall. New public NPC identities require names and summaries actually supported by the successful reply; corrected/locked/manual canon stays protected. Claims and beliefs remain qualified. Recaps, routine dialogue, unsupported account details and equivalent repeated discoveries do not create new Journal entries. Recall considers relevant participants/location and avoids duplicating the latest Journal into the same prompt. Provider failure creates no fictional knowledge. Knowledge and visual savepoints isolate optional persistence failures from successful narration.

## Database and preservation

**No SQL migration, new tables, campaign reset, recovery import or sourcebook reindex is required.** Existing message JSON gains optional visual metadata; existing messages remain valid. Existing memory and Journal structures hold continuity. No live campaign, Ravenland Mysteries, original character records or private library was modified during implementation. Tests use disposable profiles and synthetic characters. No new planner, activity controller, mandatory approval stage or ordinary exploration queue was introduced.

## Verification

- Production build and TypeScript check passed.
- `npm run test:living-world`: 8 integration tests passed, including real SQLite persistence/restart, stable identity, deduplication, manual precedence/removal, unavailable assets, private-context separation and safe capture failures.
- `npm run test:phase7`: 203 tests passed, including retained dice/Push, initialization, profile/security and recovery regressions.
- `npm run test:retrieval-check`: 608 general tests and 289 original-PDF checks passed using the actual private fifth-printing Handbook and GM Guide. PDFs and extracted private content are not included in the commit.
- `npm run test:chat-attachment:browser`: passed the retained real-browser regression for normal/pushed attachments, successes/banes, text preservation, authorization, shared history and retry without repeated mechanics (controlled provider).
- `npm run test:living-world:browser`: passed in a real Linux browser with a controlled provider and disposable profile. Tested Elda portrait assignment, stable identity and automatic Journal after restart, no repeated portrait, manual replacement/removal through the library UI, actual authorized map change followed by matching terrain, image access restrictions and preservation of rules/characters/mechanics. Five player messages produced five narration calls. Elda/Thornmere are test fiction, never production seeds.

These are controlled-provider results, **not live OpenAI storytelling acceptance**. No paid API calls were made. Native Windows installation and the player's saved Thornmere adventure were not accessible for acceptance. Test images validate matching/display mechanics, not visual interpretation of the player's real artwork.

## Windows ZIP update

1. Stop the current application with **Ctrl+C**. Preserve the existing private sandbox directory and take the usual stopped backup before updating code.
2. Download the ZIP for the Phase 7.4 commit from GitHub, extract into a **new code folder**, and open PowerShell in its `ravenland` subfolder. Keep the old code folder until the updated installation is verified. Do not extract over the private sandbox.
3. Use Node.js 24 or newer. Copy the existing private `.env.local` configuration into the new `ravenland` folder if that is where it was configured. Retain the same authorized server-side provider settings and existing map/image/sourcebook paths; relative paths must still resolve to the existing assets. Do not paste API keys into chat or commit them.
4. Run:

   ```powershell
   npm ci
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

   Use the actual existing clean Phase 7.2 sandbox path if yours differs. Do **not** run setup, clean-campaign creation, adoption, library recovery, or sourcebook reimport as part of this update.
5. Open the existing campaign, refresh with **Ctrl+F5**, and reopen any separate character-sheet windows. Confirm the existing conversation, Journal, map, character sheets, images and Rules Library are still present.

## Manual acceptance on the existing adventure

- Continue the saved Thornmere scene without resetting it. Ask Elda a direct, reasonable question and later ask what she previously said. Check coherent identity, age/role, knowledge limits and a suitable existing portrait when metadata supports one. A supported reply should answer concretely without forcing a menu or roll for every detail.
- Investigate using an attached saved success, including a pushed result where appropriate. Check that the account respects the actual final successes and existing consequences without rerolling or applying damage/resources again.
- Use the existing authorized placement/initialization capability to establish a real location. Check matching scenery from the actual hex. Mention a distant hex without moving there and confirm position/scenery do not change merely because it was mentioned. This update does not add a new free-form travel engine.
- Verify a significant new event creates an automatic Journal account, refresh/restart, then ask for a recap. Check persistence and no duplicate account. Check uncertain testimony remains testimony.
- In the existing Image Library, use **Show scene** to replace an automatic image, continue the conversation and verify the manual choice wins. Use **Clear scene image** and verify it stays cleared for that scene. Check unrelated or missing art leaves narration usable.
- Reopen sheets, restored rules and map. Verify saved rolls/Push, character values and the authoritative clock remain unchanged except through existing authorized actions.

## Limits

Image matching reads existing names/categories; it does not inspect image pixels. Poorly labeled, ambiguous or incompatible images are intentionally omitted and can be selected manually. The schema has no existing tags/descriptions field to recover. Continuity capture depends on optional structured metadata from the same narration response and conservative evidence checks; semantic deduplication is not a universal natural-language equivalence engine. Historical records are not rewritten. Prompt/regression checks establish wiring and safeguards; live narrative quality and actual artwork suitability still require the manual acceptance above with the configured provider.

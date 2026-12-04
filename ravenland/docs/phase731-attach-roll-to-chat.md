# Phase 7.3.1 — Attach saved rolls to conversational chat

## Root cause and historical reuse

Commit `7d8e1bd` introduced the existing `ravenland:attach-roll` event, campaign-scoped draft reference and `ravenland:dice-attachments` BroadcastChannel. The legacy campaign composer listened to that transport and selected the saved card.

The Phase 7 sheet bridge instead intercepted the event with “Use the explicit Phase 7 saved-roll link in the Universal Dice Tray.” The Simplified AI GM composer also had no attachment listener. Saving a roll therefore populated Shared Dice History without inserting anything into the conversation input. This was a disconnected communication path, not a missing roll or failed dice save.

The fix reuses the existing iframe event and cross-window transport. It does not restore legacy submission, combat preparation, roll batches or adjudication queues.

## Behavior and authoritative data

- In Simplified AI GM mode, the sheet's existing **Attach roll to chat** button offers the acknowledged saved-roll ID to the main conversation.
- A read-only authenticated endpoint resolves that ID in the exact isolated campaign, verifies the character's owner or assigned Table GM permission, checks available run identity, and formats the actual saved card. Client-provided dice values are never accepted.
- The composer appends the complete summary, preserving existing text. Attaching a pushed revision replaces the previous exact inserted summary when it is still present; user-edited surrounding text is retained. Repeated delivery of the same summary does not duplicate it. Existing unsaved-panel protections remain in use.
- Nothing is sent automatically. The player can add or edit prose and use the existing **Tell the GM** button. Text edited while an earlier response is pending is no longer cleared by that earlier response.
- The summary includes the character, skill/action, final successes, Push status, original/final attribute/skill/gear/artifact dice, separate attribute and gear banes, recorded damage/Willpower, already processed consequences and unbound/manual gear or attribute consequences. Utility results use their saved utility structure. Absent values are not fabricated.
- The saved-roll UUID appears in the message. On Send, the server resolves those references again and supplies `attachedRolls` to the ordinary shared narrator. These structured results outrank editable numeric claims in the player's prose. If a card was pushed after attaching, the current saved result governs interpretation.
- Attaching and sending never call the dice engine, apply damage, add Willpower, change gear, consume a result, mark a roll submitted or create a procedure. Only the existing actual Roll/Push operations perform their existing mechanics. Current saved cards and Shared Dice History remain intact.
- The GM instructions distinguish a successful pushed action from its simultaneous attribute/gear banes, forbid applying consequences again, and request meaningful uncertain skill rolls without repetitive permission questions or mandatory batches.

The read-only attachment endpoint and normal chat both enforce campaign/character access. A different character's unowned roll or a foreign/missing reference is refused. No new persistent tables, record-processing pipeline or gameplay panels were added.

## Sneak display alias and original-PDF validation

The supplied fifth-printing Player's Handbook labels the skill **Stealth (Agility)** (physical PDF page 57). This is the official registry entry, not a D&D substitution. The requested **Sneak** label is supported as a campaign display alias of that same skill. Both names resolve to the existing `stealth` ID; the sheet continues storing `skill-stealth`. The official registry, all 16 skill IDs, existing ratings and exported character data remain unchanged. The standalone/embedded sheet and attached summaries display Sneak as requested; the GM prompt explicitly explains the alias instead of falsely relabeling the original sourcebook.

## Validation

The focused tests generate a saved Sneak roll with the existing roller and legally Push it to **one success, two attribute banes and two separate gear banes**. They check all original/final faces, recorded attribute/gear/Willpower values, binding/manual-application descriptions and official-skill alias identity. Attaching is read-only; sending and replaying the normal conversation leave the full character sheets and saved dice unchanged. Editable claims do not override saved successes, and unauthorized/foreign/missing references fail.

The Chromium test performs the actual sheet-to-main-window sequence: stage Sneak, roll, Attach, Push, Attach again, add prose and Send. It verifies the preserved composer prefix, complete result, one summary for the revised card, zero provider calls before Send, one controlled SDK call on Send, Shared Dice History, permission denial, duplicate-free retry and the retained Rules Library. Dice draws and provider transport are controlled fixtures; the game UI and server routes are real. This is not a live OpenAI creativity test, and no paid call is made.

Developer checks:

```bash
npm run test:chat-attachment
npm run test:chat-attachment:browser
npm run test:phase7
npm test
RAVENLAND_REAL_SOURCEBOOK_DIR=/path/to/private-originals npm run test:retrieval-check
npm run typecheck
npm run build
```

Private original-PDF fixtures are required as documented in `tests/fixtures/private-sourcebooks/README.md`. Tests use disposable profiles and never reset the active sandbox, restore an old database over it, or modify Ravenland Mysteries. Browser testing was on Linux Chromium; native Windows execution and live-provider narration are not claimed.

## Windows ZIP update

1. Stop the current development server with **Ctrl+C**. Keep the existing sandbox, recovered library, portrait/image storage, map PNG and private `.env.local`. Do not recreate or reset the campaign or rerun library recovery.
2. Download the fixed commit ZIP linked in the completion message and **Extract All** into a new code folder. Use Node.js 24 or newer. Open PowerShell in that folder's `ravenland` directory.
3. Privately copy the existing `.env.local` if needed. Retain working AI credentials/model and absolute private-asset/map paths. Run:

```powershell
npm ci
npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
```

4. Hard-refresh the main campaign page (**Ctrl+F5**), then close and reopen any existing character-sheet windows so their bridge and versioned sheet assets refresh.
5. Enter some ordinary text in the conversation composer. Open Rose Underbough's character sheet, stage **Sneak**, roll and optionally Push using the existing controls. Click **Attach roll to chat**. The existing text and complete saved result should now be together in the main composer. Add any narrative text and click **Tell the GM**.
6. Verify that the GM interprets the saved successes and banes, while damage, gear and Willpower remain exactly as the roller already recorded them. Shared Dice History still contains the same saved roll. A manual/unbound consequence shown in the summary is not silently applied by chat.

No migration, new campaign, roll approval or additional gameplay workflow is required. Existing message size limits still apply; complete attachments are never silently truncated.

Final checks passed: **195/195 Phase 7 tests**, **608/608 general checks**, **289/289 original-PDF checks**, the actual cross-window Chromium acceptance flow, **production build** and **TypeScript typecheck**. The two focused attachment tests are included in the Phase 7 suite. Controlled provider acceptance passed; genuine live OpenAI narration remains unverified. All mutation tests used disposable profiles; the existing AI GM Sandbox and legacy campaigns were not modified.

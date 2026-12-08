# Phase 7.4.1a — Talent effects and journey narration

## Confirmed causes and implementation

The [audit](phase741a-talent-audit.md) was completed before code changes against `98549bb`.

Simplified mode intentionally disabled the legacy procedural talent command. That legacy command was also restricted to Forage and incorrectly required **Druid** for the Hunter's Path of the Forest. Saved cards and chat attachments had no verified talent outcome, so conversational navigation read raw failure even if the narrator accepted a typed talent claim. The previous narration guard matched only a few completed-travel phrases while `intent.after` was absent; it missed present-tense arrival and mismatches after partial/previous receipts.

This hotfix adds a small explicit set of supported effects to existing saved cards, an authenticated resource transaction and one optional inline **Apply Talent** selector in the existing embedded result. It does not enable the old controller, create another roll store, require an approval stage, reset the campaign or add a model call.

## Verified support matrix

Rules were checked against the actual private fifth-printing Handbook. Runtime use also requires indexed original evidence and no unresolved applicable House Rule override. No PDFs or source bodies are committed.

| Ability | Supported behavior | Required established context |
| --- | --- | --- |
| Path of the Forest 1 | Hunter; 1 WP automatic success after a failed final Survival roll, including a pushed failure | Current bound Lead the Way step, or the existing GM's Forage/Hunt/navigation roll request |
| Path of the Forest 2 | Hunter; 1 WP automatic cold-endurance success after failure | Existing GM Cold/Endurance request; no new Cold controller |
| Path of Words 2 | Peddler; 1 WP automatic success for persuading an NPC to believe a statement | Existing public NPC ID and the GM's specific belief/Manipulation request; generic Manipulation is insufficient |
| Path of Treasure 2 | Peddler; Uncommon 1 WP, Rare 2 WP automatic availability success after failure | Actual single-D6 Supply result, current visited Village/Castle, GM-requested item name and unambiguous original gear-table rarity |
| Nocturnal | Goblin with the owned kin talent; spend the selected WP amount for that many added successes | Stealth/Sneak and GM-established Dark/Dim lighting; Bright/unknown lighting has no option |
| True Grit | **Deferred** | Repeated Push history and repeated consequence accounting are not safely implemented by the existing one-Push engine. Never represented as success. |
| Pride | **Deferred** | Existing AI session IDs/recaps do not yet supply verified Pride relevance, once-per-session use and failed-Pride cooldown accounting. Development run IDs are not substituted for game sessions. No free D12 or automatic success is offered. |
| Path of the Plains 2 | **Deferred** | Mounted combat evidence and all printed escape restrictions must be committed by an existing authorized combat operation; no unverified escape is applied. |

Printed-page references (stored citations use physical PDF pages): Hunter p. 66; Peddler pp. 68–69; kin pp. 62–63; mounted escape p. 70; Pride pp. 34/50–51; Supply p. 179 and original gear tables. Corrections to the supplied/previous implementation: Forest belongs to **Hunters**, not Druids; Supply is **D6 availability**, not a normal skill-success pool. Owned, source-verified Half-Elf Psychic Power can reduce a two-point Treasure activation to one actual WP because the first point counts as two; this is separate from adding success dice.

Unknown item rarity or context never grants a guessed result. Supply does not add items, grant units, deduct coin or move inventory. Words affects the specific belief check, not NPC knowledge or impossible obedience. Nocturnal adds successes separately and does not erase banes or Push effects.

## Player workflow

Normal use remains **Roll → optional Push → Attach Roll to Chat → Tell the GM**.

For eligible results: **Roll → optional Push → Apply Talent → Attach Roll to Chat → Tell the GM**. The compact selector contains only owned, context-appropriate options. WP cost is shown; insufficient WP disables the option. Selection applies the effect immediately, with no modal or extra confirmation. Finish Push decisions first: this hotfix treats the applied talent as the final outcome annotation and disables later Push on that card. This is an application boundary, not a claim that the book generally forbids all such timing combinations.

The same saved result displays raw rolled successes and original/final dice, plus the effect and already-spent WP. If the UUID is already in the draft composer, its canonical block refreshes in place, preserving surrounding text. Applying a talent does not automatically attach a previously unattached result or send chat. Other windows use the existing attachment channel and campaign refresh.

Situational details come from small validated metadata on the **same existing GM roll request**: activity, actual NPC/statement, current settlement/item, or established lighting. The server checks the saved request's scene, character, skill and timing. A client-edited label or typed claim cannot create eligibility. For old unbound results without reliable context, the option stays unavailable and the saved result is preserved. This does not create a questionnaire or second planning call.

## Storage, authorization and resource accounting

No SQL migration or new table. Existing dice cards gain optional `talentEffects[]`. Each effect records operation UUID, explicit supported ability, actual rank, WP cost, action/context, effect type, added successes, originating roll revision, current profile run, source citation and timestamp. The original dice faces, raw success totals, recorded damage, gear application and Willpower gains remain unchanged.

`roll-talents.ts` uses existing profile enrollment, character authorization, `sheetFor/applySheet`, indexed-source access, `writeStationarySession`, SQLite `BEGIN IMMEDIATE` and `phase7_roll_commands`. Only the exact new `/api/gameplay/talents` route is added to the existing Phase 7 mutation allowlist; legacy gameplay restrictions remain intact. WP deduction, effect storage, revision increment and command receipt commit together. A write failure rolls all of them back. The existing resource field remains the only WP balance.

Retries with the same command ID recover its receipt. A second independent click/window for the same recorded effect returns the saved effect without a second charge. A new effect waits until an already processing GM reply finishes, preventing an outcome from changing underneath that narration snapshot. A conflicting amount, stale revision, missing talent, invalid rank/skill/context, insufficient WP, wrong ownership/campaign/run or consumed/bound procedure is rejected. New POST bodies cannot submit effect records or a `forceSuccess` flag.

Attachments now resolve authoritative effective outcome data alongside raw results. They state talent, rank, WP already spent and effective successes. Narration is instructed to preserve the raw failure and prior Push effects and never charge resources again. Automatic actions mean the qualifying action succeeds; they do not manufacture extra rolled sixes. Nocturnal's extra successes remain distinct from rolled successes.

## Journey integration and the unresolved Windows leg

`prepareJourney` still performs the existing geometry, terrain, quarter budget, fresh binding and consumption checks. Only a verified **forest-navigation** effect can satisfy the failed Lead the Way check. Raw `result.successes` stays zero. The existing entered prefix and remaining allowance determine the destination and clock; the talent itself moves nothing.

No historical message is replayed during installation. No WP is automatically spent, and no old roll is automatically rebound. In the actual Windows profile, inspect the saved Grogahx UUID through the sheet:

- If it remains unconsumed and its segment/step/from/target still matches the pending Q34 → Q32 leg, eligible talent use can apply to that existing roll without rerolling. Attach the updated result and tell the GM normally; the existing journey receipt commits the remaining legal movement/time once.
- If it already resolved a D66 mishap, movement, time or another authoritative procedure, it cannot be reopened. The interface/API explains consumption rather than rewriting history. Use existing Table GM correction capabilities for any necessary explicit correction; this hotfix does not invent a retroactive repair.
- If the binding, ownership, profession/rank, WP or context cannot be verified, no effect or expenditure is recorded. An unbound typed claim cannot supply a new binding. Preserve the UUID and inspect the specific reason rather than blindly rerolling or copying chat.

The live Windows database is not accessible here. Development tests establish the equivalent open-terrain two-step case in disposable geography; they do not establish whether the player's particular Q34 roll is still legally recoverable. Rose's saved result and Push consequences are never consumed or applied again by talent use.

## Narration synchronization

Every simplified GM context now includes an explicit `journeyAuthority` snapshot: actual current hex, committed route prefix, pending target, status, unresolved checks, remaining movement capacity, an already verified result waiting for attachment (when present), actual date/quarter and the distinction between approaching and arrival.

The existing `journey_narration_conflict` path now validates current-coordinate arrival claims even after partial/previous receipts. It catches forms such as “you reach Q32,” “the group arrives at Q32,” “you are now in Q32” and unsupported completed-quarter claims while the stored position is Q34. It permits approaching a pending target, normal NPC dialogue and clearly historical/conditional references. Unsupported talent-expenditure/success claims are also withheld. An invalid response produces an explicit error; it is not replaced with a canned success or retried through a second paid call.

The authoritative receipt remains the basis for all movement/time. Local prose validation is targeted defense, not a proof of perfect semantic interpretation of every possible fictional sentence. Sourcebook/NPC data are not rewritten to agree with prose.

## Validation

| Check | Result |
| --- | --- |
| `npm run test:phase7` | 227 passed, including 10 talent/narration tests |
| Final focused talent + journey + living-world integration run | 32 passed |
| `npm run test:retrieval-check` | 608 general checks + 289 actual original-PDF checks passed |
| `npm run test:roll-talents:browser` | Passed: actual inline selection, pushed zero-success result, one WP spend, unchanged dice, in-place draft refresh, no auto-send, remaining open-terrain movement/time, one controlled narration call, restart and desktop/mobile access |
| `npm run test:chat-attachment:browser` | Passed: normal/pushed attachments, banes, text preservation, ownership and retry without repeated consequences |
| `npm run test:living-world:browser` | Passed: NPC/Journal continuity, manual image precedence/clear, actual terrain, preserved sheets/rules |
| `npm run test:conversational-journey:browser` | Passed: actual movement/time, route history, imagery, retry and restart |
| Production build / TypeScript | Passed |
| Live Windows / live OpenAI / saved Q34 recovery | Not run; acceptance remains required |

Focused tests cover source-backed Forest/Words/Treasure/Nocturnal cases, both Supply costs, dark/dim versus bright, invalid/missing talents and ranks/profession/skill, insufficient WP, stale revision, ownership, atomic rollback, duplicate/concurrent use, a pending GM reply, persistence, consumed rolls, typed claims, partial travel, and strengthened coordinate/time guards. Secondary ability tests verify refusal, **not** successful True Grit/Pride/escape implementation. The legacy Forest fixtures were corrected from Druid to Hunter and a negative Druid case is included. No unresolved automated failure remains.

 All automated profiles/characters are disposable and synthetic; source tests use actual private originals. Controlled provider fixtures are explicitly labeled. No live campaign or recovered library was changed, and no paid OpenAI call was made.

## Windows Command Prompt installation

1. Stop the old server with **Ctrl+C**. In its existing working `ravenland` folder, take a stopped backup outside the sandbox:

   ```bat
   npm run phase7:backup -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox" --output "C:\Users\creba\Documents\Test 2\Ravenland-Backup-741a" --quiesced
   ```

   Use a new unused output folder if that name already exists.
2. Download the commit ZIP linked in the completion message. Extract into a new code folder and name the extracted repository folder `Ravenland-741a`, containing `ravenland` directly. Keep the old code folder and the existing private sandbox intact.
3. In **Command Prompt**:

   ```bat
   cd /d "C:\Users\creba\Documents\Test 2\Ravenland-741a\ravenland"
   node --version
   npm ci
   ```

   Use Node.js 24 or newer. Copy your private `.env.local` configuration if used, preserving server credentials and the existing absolute map/image/sourcebook paths. Do not paste keys into chat or overwrite the sandbox with the new code folder.
4. Launch against the **same** profile:

   ```bat
   npm run dev:phase7 -- --directory "C:\Users\creba\Documents\Test 2\Ravenland-AI-GM-Sandbox"
   ```

5. Refresh the main browser with **Ctrl+F5**, close and reopen separate sheet windows so the new embedded-sheet asset loads. Verify conversation, Journal, map, images, character sheets and Rules Library remain present. No adoption, clean-campaign creation, migration, sourcebook recovery or reindex command is required.

## Manual live acceptance — not claimed by development tests

**A: Existing navigation.** Inspect actual position/quarter rather than assuming Q34/Morning. Open Grogahx and check Hunter, Forest rank and current WP. Locate the existing failed final Survival result. If its current pending binding is valid and unconsumed, choose Forest under Apply Talent. Check one WP deduction, unchanged raw faces/zero successes and effective navigation success. Attach the refreshed UUID and resume naturally. Verify actual map destination, remaining-quarter accounting, route history and narration agree. Do not force a consumed or unbound old result through.

**B: Normal roll.** Roll and optionally Push without using talents, then attach/send. Existing damage, banes, WP gains and chat remain unchanged.

**C: Retry/restart.** Refresh/reopen sheets, resend the same UUID and restart the server. Check the effect/WP balance persists, no additional WP charge, duplicate movement/time or repeated Push consequences occurs.

**D: Other abilities.** Where actual characters qualify, test Words with a real belief request or Nocturnal with established dark/dim lighting. Do not edit live characters to manufacture eligibility; use disposable fixtures for other roster combinations. Treasure must validate the item row and settlement, without granting inventory.

Native Windows installation, live OpenAI quality and the saved Thornmere continuation remain acceptance work on the player's machine. True Grit, Pride and mounted escape remain explicitly deferred rather than reported as passing implementations. Existing broader Phase 7.4.1 travel limitations also remain; this hotfix does not add water/mounted journeys, forced marches or new condition automation.

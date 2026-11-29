# Phase 7.0C — Stationary Quarter-Day completion and the unified sheet roller

## Branch, baseline and isolation

This implementation is on `feature/phase-7-narrative-gm`, starting at Phase 7.0B.2 commit `e76a7771da6b90c938aa1cf08aea6005aca3e65c`. The completion message links the final pushed commit. Both Phase 6 references remain at `41a274aeb15e66aeb86c7eff3f4a8322084fa15d`:

- `ravenland-ai-gm-prototype`
- `archive/phase-6-baseline`

No live Ravenland Mysteries database is opened, adopted or migrated. Destructive tests use temporary synthetic profiles. Sourcebooks and portraits stay outside Git. Neither deployment nor page loading authorizes historical effects or time advancement.

## Explicit migration and preserved profiles

`phase7:upgrade` now installs `004_stationary_completion` after the existing foundation, roll-queue and test-run migrations. It adds consequence receipts, structured decisions, completion receipts, narration claims, ongoing conditions, injury audit and per-activity opt-in records. The active-procedure uniqueness key includes its dependency, allowing separate legitimate exposures without reusing one roll.

Installing the schema preserves the exact existing session, saved dice, Push costs, source documents/indexes, manifest, checkpoints and asset paths. The upgrade reports `historicalEffectsApplied: false` and `clockAdvanced: false`. Running it again is harmless.

New submitted plans use C immediately. An old B/B.2 plan remains preserved until the actual Table GM reviews it and selects **Resolve preserved activity under Phase 7.0C**. Adoption derives follow-ups from its real saved results; it does not reroll them or guess their outcomes. An old failed Camp test receives its missing D66 request, while an existing Foraging mishap 1 becomes the printed poisonous-provision result.

## One character-sheet roller

C profiles retire the separate Universal Dice Tray presentation. The existing sheet Dice Pool, Roll button, Results, original/pushed faces, banes, negative Skill Dice and Artifact Dice remain the presentation. A compact **Roll type** selector adds D6, D66, D8, D10, D12, D20 and bounded custom expressions.

**Linked procedure** selects the precise pending request. A single pending request can be staged automatically; multiple compatible requests require an explicit choice. Saved dice go through the existing Phase 7 server service. There is no local RNG or second mechanics engine in the integrated roller.

An explicit miscellaneous selection persists through background request refreshes. It never silently satisfies a new request. **Saved dice history** offers reviewed compatible linking, with server checks for activity, character, expression, revision, timing and prior usage. Older-run/older-activity dice cannot be borrowed. D66 remains two D6 digits, never a uniform 1–66 roll. Procedural and utility dice cannot be pushed; actual pool procedures retain their lawful Push decisions.

Miscellaneous dice can also be saved between plans, scoped to the current test run. They do not create a second activity and cannot later be retroactively used to satisfy a request created after them.

## Original Handbook evidence

All adapters verify applicable indexed original fifth-printing Handbook evidence at runtime. They fail closed for absent/ambiguous sources, missing character values and unhandled scoped house rules. The tests use the actual PDFs, not replacements.

| Procedure | Printed pages | Physical PDF pages |
|---|---:|---:|
| Watch and encounter frequency | 149–150 | 153–154 |
| Foraging mishaps, yield and season | 150–151 | 154–155 |
| Make Camp and both halves of its mishap table | 154–155 | 158–159 |
| Rest, Sleep and bare-ground sleeping | 155–156 | 159–160 |
| Broken recovery and critical healing units | 108–109 | 112–113 |
| Food, Water, Sleepy and Cold conditions | 111–112 | 115–116 |
| Blunt critical 25–26 | 197 | 201 |
| Quartermaster | 79 | 83 |

Terrain and seasonal modifiers remain those verified by the B adapters and unified campaign calendar. Quartermaster rank 2 now waits for the actual current campsite before adding the printed **+2 Scouting** bonus. A planned campsite never supplies that bonus.

### Foraging mishaps

| D6 | Implemented result |
|---:|---|
| 1 | One unit of **Vegetables**, tagged with the printed Potency 3 poison hazard. No healthy Food die increase and no snake encounter. |
| 2 | One Strength damage, a real Healing request, and one further Strength damage if that roll fails. Either result removes the leeches. An able party healer can be selected. |
| 3 | Linked D6 healing duration and one dated Sprained Ankle record, equivalent to blunt 25–26: RUN is slow while the injury remains active. |
| 4 | Recorded torn clothes, a Cold/Endurance procedure and a Crafting repair choice. Declining repair leaves the restriction recorded; it does not invent a repair success. |
| 5 | A specifically identified pending savage-animal attack. The full animal/attack scene cannot be waived as routine completion. |
| 6 | A persistent-animal narrative checkpoint requiring a specific Table GM scene disposition. It awards no invented damage or resources. |

The mishap table specifies poison **Potency**, but not which poison type. Eating that unit therefore requires a specific poison-type/opposed-procedure ruling. C does not guess lethal/sleeping/another poison or silently consume it as a harmless meal. The hazard and original roll identity persist.

### Making Camp mishaps

The original rule explicitly says a failed attempt still produces a **less pleasant camp**, with a hidden GM D66 mishap. C records `failed_procedure` and `less_pleasant`, never a successful sheltered campsite after a failed roll.

| D66 | Implemented consequence / required checkpoint |
|---|---|
| 11–13 | Group Water resource dice decrease one step. |
| 14–16 | Group Food resource dice decrease one step. |
| 21–25 | The campsite prevents Sleep until replaced. |
| 26–32 | No Sleep and separate Cold checks for the party. |
| 33–36 | Separate Cold checks for the party. |
| 41–42 | Pending fire attack: five Base Dice, Weapon Damage 1 per adventurer, plus MOVE/actual equipment decisions. |
| 43–45 | One Agility damage per adventurer and no Sleep at this campsite. |
| 46–51 | A saved random-party-target roll, persistent lice/no-Sleep condition, actual Healing and one Agility damage per actual day until treated. Treatment may be explicitly deferred; the condition remains active. |
| 52–54 | Pending four-Base-Dice mosquito attacks against Empathy. |
| 55–56 | Pending savage-animal attack and actual GM animal choice. |
| 61–63 | A saved random target, then a real recorded item selection and scoped found/lost disposition. |
| 64–66 | A saved random target and actual item marked broken, requiring Crafting repair. A broken weapon has zero current gear rating. |

Empty inventories are reviewed explicitly rather than inventing equipment to lose. Hidden GM campsite dice are absent from ordinary roll/campaign projections. Required attacks remain durable, source-identified checkpoints; C does not route them into a Phase 6 combat controller or pretend they ended.

## Verified effects and resource semantics

`applyVerifiedStationaryEffects` is the single C effect-application boundary. It records each effect once, keyed to its activity/procedure. Rolls, follow-ups, effects and existing Push costs share the dice transaction. Completion applies only remaining verified effects and its own recovery/resource changes. Previously committed Push damage, gear damage, WP gains and talent spending are not charged again.

Successful food foraging creates individually identified fresh **Vegetables**. Gatherer yield remains source-backed. Water foraging fills recorded group water dice to D12. Vegetables are not automatically cooked Food or an arbitrary Food-die increase. Daily needs can use actual fresh provision IDs or actual resource dice; a unit cannot feed two characters. Raw provisions expire after four quarters. Unknown/poisonous/stale allocations cannot become healthy meals.

Night's daily-needs review is a compact real choice: recorded resource dice, actual provisions, or an explicitly unmet Food/Water need. Resource depletion is committed from the saved die, once. Hungry/Thirsty recovery restrictions, daily Thirst damage, weekly Hunger damage and due fatal deadlines are retained. Time cannot silently pass over an unresolved lethal deadline. An unrecorded earlier portion of the first synthetic day is not treated as a proved full day without Sleep.

Sleep counts as Rest only when it actually succeeds and is not prevented by the camp, lice or bare-ground procedure. A new camp being built in the same quarter does not remove the initial sleeping constraints. Bare-ground Sleep gets its own Survival and Cold checks. Broken recovery uses the verified D6-hour procedure and returns one point when lawful; it does not grant a second full quarter of recovery in the same transition. Rest respects Hunger, Thirst, Sleepiness and Cold restrictions and does not cure critical injuries.

Missing actual Healing/Endurance/Crafting values produce a precise sheet/recheck requirement without losing the already saved mishap. Record the character's actual value; the engine does not silently infer training from an empty field.

## Injury lifecycle

The actual mishap and duration request IDs remain bound to the injury. Dates/quarters and countdowns use the existing unified campaign calendar and `injuryProgress` adapter.

Each managed injury has **Correct / Void Injury** for the actual Table GM. It opens a preview tied to the injury, campaign revision and test epoch, with a reviewed reason and confirmation. Corrections retain before/after metadata and audit. Void retains the record with inactive status; it does not reverse Push damage, costs or unrelated effects. Calendar-due healing can be confirmed separately. Direct sheet imports/edits cannot bypass these C injury operations.

## One completion service

`executeQuarter` authenticates the actual Table GM. `commitQuarter` verifies current activity/clock identity, opt-in, all mandatory requests and decisions, daily needs, pending scenes and encounter disposition. In one transaction it:

1. Applies remaining verified consequences.
2. Records recovery, resource and time-dependent effects.
3. Writes a unique activity completion receipt and consolidated packet.
4. Advances the existing campaign quarter/calendar exactly once.
5. Writes one Journal entry, message and transition event.
6. Clears the active pointer for the next plan.

The old Phase 6 Quarter-Day, conversational journey, legacy dice and encounter controllers remain blocked. No journey record or second administrative completion form is needed.

The Table GM may use **Complete Quarter-Day**, or conversation such as **“Return to camp and complete the Evening quarter-day.”** Both use this same operation. A blocked request explains the exact missing roll, choice or source checkpoint. Completion/decision requests refresh the revision only while the intended activity, run and clock are unchanged; they never silently retarget a new quarter.

The remembered automatic option is off by default. It authorizes a ready routine completion, not Pushes, WP expenditures, target choices, encounter waivers or unsupported rules. The saved authorization must still belong to the current actual Table GM. A failure in automatic completion cannot roll back an already saved legal die: the mechanical transition has its own savepoint.

### Encounter disposition

Prepared Scouting, encounter determination and detection remain distinct. C does not claim to have implemented the Encounter Director. The choices distinguish:

- An explicit current synthetic-test waiver, not a successful no-encounter roll.
- A Table GM review of a saved, unlinked authorized external procedure, with source reference and review evidence.
- An actual pending encounter, which holds completion.

C never silently omits the requirement or treats Watch success/failure as an encounter result. Fully automated encounter generation/detection/surprise belongs to 7.0D.

## Consolidated narration and actual request counts

The immutable receipt carries date/location, completed and next quarters, assignments, original/final outcomes, committed Push/talent interventions, effects, campsite, injuries, weather and encounter disposition. Only numeric/mechanical character changes are copied; private backgrounds are excluded.

A narration claim allows one configured provider attempt per completion. The real OpenAI SDK and existing server credentials/model settings are used. Ordinary dice, deterministic mishaps, polling, page reload and receipt retries make zero model calls. Without credentials the grounded engine summary remains usable with zero provider calls.

The engine writes the factual transition summary. A bounded model pass supplies atmosphere; invented mechanics/entities or unsupported wording fall back to the factual summary. The single narration is shown in conversation; the resolution panel links to it. An outage or process restart never reruns the mechanical transaction to repair prose. An interrupted in-flight narration keeps the saved fallback instead of issuing another automatic provider call.

Chromium acceptance uses the actual SDK with a controlled transport: **one transition request, zero declaration requests for the deterministic example, zero dice/follow-up requests**. No paid OpenAI call is claimed. Live-provider prose quality is not validated by the controlled test.

## Reset after completion

The reset adapter recognizes migration 004. It archives completion/effect/decision/condition/injury records and narration state along with the session before restoring the reviewed synthetic checkpoint. A new run hides old receipts from the active loop. Old commands and stale windows cannot mutate the new run; refresh character windows after reset.

The restore covers clock, attributes, WP, resource dice, inventory, injuries, campsite, active plans and saved test dice. It preserves books/indexes, portrait files, references and GM configuration. Existing B.2 checkpoints remain checkpoints; installation does not replace them with the current post-roll state.

## Browser evidence and validation

The complete general regression suite passes **608/608** tests and the original private-PDF retrieval/integration suite passes **289/289**. The Phase 7 suite passes **84/84**, including **33** focused C completion cases. Typecheck and the optimized Next.js production build pass. All six Chromium suites pass, including the final C run after the accessibility and narration-display fixes. The exact pushed SHA is in the completion message.

The five earlier Chromium suites pass: Phase 7 planning, persistent rolls, original-PDF upload, familiar interface and hosted authorization. The hosted test also rejects ordinary-player quarter completion, automatic completion, encounter waiver and injury void operations. The C desktop/mobile suite passes the committed transition, utility/pool controls, reviewed linking, injury void, reset and restart checks.

Source-level evidence includes every Camp range and every Foraging result; duration/void, source confidentiality, preserved old tests before adoption, competing completion clients, existing Push costs, automatic authorization, daily needs and rollover. Browser evidence exercises real sheet controls and the actual HTTP transition, not a rendered-component mock.

Screenshots:

- [Committed Evening-to-Night dashboard](phase7-0c-screenshots/phase7c-evening-to-night.png)
- [Unified roller on mobile](phase7-0c-screenshots/phase7c-unified-roller-mobile.png)
- [Injury review/void on mobile](phase7-0c-screenshots/phase7c-injury-void-mobile.png)

The browser verifies one completion receipt, one Journal entry, the actual Night clock/sidebar, saved campsite/provisions, one controlled narration, refresh, pending-quarter restart and reset back to Evening. It also verifies utility dice, negative Skill Dice, an Artifact Die, reviewed saved-roll linking and the linked injury-duration procedure. No legacy gameplay endpoint is called.

## Scope limits and specific pending procedures

The implemented activity set is Make Camp, Forage, prepared Keep Watch, Rest and Sleep. Hunt, Fish, Cook and other unsupported activity procedures cannot be marked complete generically. Full random encounters, attacks/combat scenes and travel remain later milestones.

Attack-producing mishaps are held with their printed dice/damage requirements. Poison ingestion requires the source-specific type/procedure ruling described above. Repeated cold exposure needs an established interval or actual warmth; C does not invent a weather interval or pass silently over the danger. Broken gear remains broken until an authorized Crafting repair; selection of a broken item is not a repair success. Missing/ambiguous source evidence, unrecorded character values and unsupported house rules remain explicit holds.

A named-date boundary without an established campaign calendar cannot be guessed. Night-to-Morning preserves existing weather; an existing environment is marked for new-day weather review rather than silently overwriting manually established conditions. The new encounter/travel systems are not claimed as implemented.

## Exact Windows update instructions

Stop the existing server with **Ctrl+C**. Open PowerShell and replace the two example paths with your real checkout and existing Phase 7 profile:

```powershell
$Checkout = 'C:\path\to\Forbidden-Lands'
$Profile = 'C:\path\to\phase7-development'
Set-Location $Checkout
git status --short
git switch feature/phase-7-narrative-gm
git pull --ff-only origin feature/phase-7-narrative-gm
Set-Location (Join-Path $Checkout 'ravenland')
npm ci
$Backup = "$Profile-backup-before-7c-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
npm run phase7:backup -- --directory $Profile --output $Backup --quiesced
npm run phase7:upgrade -- --directory $Profile
npm run dev:phase7 -- --directory $Profile --port 3000
```

Preserve your own edits if `git status` reports them. If any command fails, resolve that error before continuing; do not delete/reset the profile. Back up successfully before upgrading.

Open **http://127.0.0.1:3000** and use **Ctrl+F5**. Reload all character windows. Do **not** run `phase7:setup`, create another campaign, re-upload the Handbook, replace the sourcebook directory or recreate the administrator token.

For the preserved pushed test, review its saved state and select **Resolve preserved activity under Phase 7.0C**. The new GM camp D66 and other required follow-ups will appear without replacing the old dice. Use the sheet's **Linked procedure** selector and the existing Roll button. Record the actual character skill if a follow-up identifies a missing value.

Resolve all required choices. For synthetic testing, explicitly record the current encounter waiver if that is the intended test. Then say **“Complete the Evening quarter-day”** or use the one completion button. The sidebar, Journal and conversation must show **Night** after the receipt commits. Automatic completion is optional and requires its own Table GM authorization.

To repeat, use **Development Testing → Reset Test Quarter**. If no prior reviewed checkpoint exists, first review **Create Fresh Synthetic Test Baseline**; it archives the old test before replacing its mechanical state. Refresh open sheets after any reset. This never modifies Ravenland Mysteries.


## Required report index

| Requested item | Evidence in this report |
|---|---|
| 1. Branch and final SHA | Branch/baseline above; exact pushed SHA in completion message. |
| 2. Preserved Phase 6 | Both unchanged Phase 6 references listed above. |
| 3. Migration/profile upgrade | Explicit additive migration 004; no historical effects or advancement. |
| 4–5. Unified roller/redundant UI | Existing sheet roller transport, exact bindings, miscellaneous/history review; C removes the separate Universal Dice Tray. |
| 6–7. Procedures/source evidence | Source-page table and full Camp/Forage range tables above; Rest, Sleep and prepared Watch adapters. |
| 8. Persistent consequences | Effect ledger, daily-needs allocations, conditions and transaction receipts. |
| 9. Injury semantics | Audited preview/correct/void/calendar-due healing; no unrelated cost reversal. |
| 10–11. Completion/authorization | One stationary transaction; actual Table GM authorization and optional remembered preference. |
| 12–13. AI packet/request counts | Consolidated committed packet; one controlled SDK transition attempt, zero per-die requests; no paid OpenAI call. |
| 14–15. Browser/source integration | Validation results and desktop/mobile artifacts below; original private PDFs used. |
| 16–17. Existing profiles/reset | Preserved saved Push, books/assets/configuration; explicit activity adoption; archived synthetic reset and stale-run rejection. |
| 18. Unsupported procedures | Named attack/encounter scenes, poison-type ruling, repeated exposure and travel limitations above. |
| 19. Windows instructions | Exact PowerShell procedure above; existing profile only. |
| 20. Evening-to-Night proof | Chromium asserts committed database state, sidebar, Journal, campsite and provisions; screenshot shows Night on 13th Springrise, 1165 at V09. |

# Phase 7.0C.1 — Cold follow-up repair

## Branch and preservation

Implemented on `feature/phase-7-narrative-gm`, based on C commit `e91bde2132e792b66b829c30a1b1f1fe6140ffb4`. The completion message supplies the exact pushed hotfix SHA. Phase 6 references `ravenland-ai-gm-prototype` and `archive/phase-6-baseline` remain at `41a274aeb15e66aeb86c7eff3f4a8322084fa15d`. Ravenland Mysteries is never opened or changed.

The existing cloud synthetic profile was inspected read-only: it is still Evening, has no Cold requests, and its four characters lack stored Endurance fields. It is not the user's Windows save. Windows server logs/database were not attached, so this report distinguishes reproduced defects from observations of that machine. All development writes, fault injection and browser acceptance use disposable profiles. No existing profile is reset or auto-reconciled.

## Exact reproduced causes

1. A missing current attribute or skill causes `procedurePool` to return a specific error. Follow-up creation preserves the campsite mishap and queues a null expression with that explanation. This is correct preservation behavior; a displayed default zero on a sheet is not proof of a stored rating. C's stationary fixture populated Endurance with zero and did not exercise the missing-value path.
2. **Recheck only rebuilt a follow-up when its expression was already a pool.** A null expression skipped reconstruction, had its review cleared, and was unconditionally promoted to `awaiting_roll`. Even after the actual skill was entered, Recheck could therefore leave a falsely playable null request.
3. The bridge interpolated `expression?.skill` without handling a missing expression, producing **“cold — undefined required”**. Its Roll button could remain available. The server rejected the command before rolling with “Resolve the pending decision or review before rolling.” This also explains rejection without an added Gear Die: it was not only a pool mismatch.
4. A valid request with an unexplained extra Gear Die separately fails exact authoritative-pool validation. It must be approved before the roll; a saved incompatible result is never retroactively rewritten.
5. Generic bridge messaging obscured the specific server rejection. Ambiguous transport failure must retain the same operation identity, so receipt lookup occurs before any new RNG.

The browser test explicitly restores the historical `awaiting_roll`/null-expression state, posts to the real HTTP route, verifies HTTP 409 with `procedure_not_ready`, repairs it through the actual Recheck control, then saves and Pushes the linked Endurance roll.

## Original fifth-printing Handbook evidence

| Official rule | Printed page | Physical PDF page |
|---|---:|---:|
| Endurance uses Strength, including bitter cold | 51 | 55 |
| Cold exposure, intervals and shelter | 111–112 | 115–116 |
| Extra protection such as a blanket can provide Gear Dice | 112 | 116 |
| Failed Cold roll: Strength and Wits damage, condition, recovery restrictions | 112 | 116 |
| Modifications change Skill Dice, including negative dice | 47 | 51 |
| Push once, retained successes/banes and Push costs | 44–46 | 48–50 |
| Gear wear on a pushed Gear Die | 50 | 54 |
| Camp mishap exposure remains distinct from the Cold roll | 154–155 | 158–159 |

The indexed original Handbook is checked at runtime. A blanket is explicitly supported as protection, but this passage gives **no fixed +1 blanket rating**. No item-specific number is invented or automatically assigned. Ordinary modifiers change Skill Dice; a deliberate Base/Gear change that differs from that treatment is marked as a scoped house ruling. The Cold rule's permitted protective Gear Dice have their own category and an explicit GM adjudication of the unspecified rating.

Failure applies one Strength damage and one Wits damage, sets Cold, and blocks Strength/Wits recovery until actual warmth is established. It does not create a critical injury. Repeated checks retain the established exposure interval; the hotfix does not choose a new hourly/daily schedule. Existing C warmth and pending-exposure safeguards remain in place.

## Request and roller repairs

Recheck explicitly recognizes the supported follow-up pool procedures even when the old expression is null. It rebuilds from the owning character's actual current values, verifies sources, restores Push eligibility, and clears the review only on success. Missing values keep a specific field-level explanation and a direct sheet link. A null-expression request cannot be rolled or displayed as an undefined playable procedure.

For Cold, the request identifies the same character, activity, parent mishap, source references, revision and run. New cards also carry the current run ID and the scoped approval IDs that existed when generated. Later rulings cannot retrofit a known miscellaneous outcome. Historical cards without that new field retain the existing timing and unique-activity checks; resets never reuse activity IDs.

The existing sheet roller has a compact **Roll Modifiers** disclosure for Cold. It shows base source-backed pool, the automatic Cold adjustment (zero unless a supported rule establishes otherwise), scoped modifications, authorization and final pool. It provides Recheck and the necessary explanation/classification/value/item controls. It does not add another dice interface.

- **Temporary situational modifier:** actual Table GM authorization; adjusts Skill Dice.
- **Cold protective equipment:** actual owned item with stable ID; Gear Dice permitted by the Cold rule, with the unspecified numeric rating explicitly adjudicated by the Table GM. It is not advertised as a printed blanket +1.
- **Scoped house ruling:** deliberate exceptional Base, Skill or Gear adjustment, visibly distinguished from official treatment.

Adjustments are limited to an unrolled current Cold request, recorded with actor/time/reason/source/item and shown in Advanced Diagnostics and the immutable completion packet. They never rewrite permanent sheet attributes or equipment statistics. Inventory changes invalidate an equipment-dependent pool until reviewed. Once dice are saved, adjustments cannot be changed on that result. Existing miscellaneous pool selection remains flexible; linked requests continue to require the approved authoritative pool.

## Saving, Push, reviewed linking and failure safety

Normal Cold pools use the existing authoritative RNG, roll receipts and shared Push engine. Original faces remain immutable; eligible dice reroll once; Base/Gear banes, attribute damage, WP and final outcomes use the same machinery as other legal pools. Cold mishap follow-ups do not disable Push. Successful rolls are finalized normally; additional-success Push authorization is not newly introduced for a resisted Cold exposure.

Pending Cold requests expose compatibility diagnostics for saved unlinked results. **Link existing Endurance roll to Cold check** requires the reviewed checkbox and validates character, skill, original pool, authorized modifiers, activity, run, timing, prior use, source and current sheet state. No RNG occurs during linking. Incompatibility is explained; no text explanation can override it. Modifier approval must match the request's current authoritative pool; it never changes saved faces.

A previously pushed saved Cold pool can be recovered only when its persisted Push provenance and post-damage attribute state match the original verified request. Validation reconstructs that pre-Push attribute only in a temporary comparison copy. It never restores the real attribute or reapplies WP/damage. Where reconstruction cannot be verified, linking is rejected specifically. Old unrelated/used rolls remain in history.

The API returns safe `code`, `error`, `nextAction` and `retryable` fields. Cases include `missing_character_value`, `source_review`, `stale_request`, `pool_mismatch`, `procedure_not_ready`, `equipment_unavailable`, `not_authorized`, `roll_already_used` and retryable persistence uncertainty. Detailed private source content and stacks are not returned to players. Failed transactions leave dice, requests and character state unchanged. A definite validation rejection releases only its unsaved pending command, allowing pool correction in the same sheet window. Ambiguous transport errors retain the original operation; an API failure after a committed roll is explicitly reported as saved and recoverable. Ambiguous retries retain the same operation ID; the saved receipt is checked before generating dice. Narration failure after a committed roll cannot justify a new roll.

## Existing Evening recovery — no reset

1. Stop and back up the existing Windows Phase 7 profile using the commands below; update the same branch.
2. Reload the campaign and all sheet windows with Ctrl+F5. Do not reset, rerun setup, recreate the party or re-upload already indexed sources.
3. Open each pending Cold check. If a real Strength/Endurance value is missing, record the actual value on that character's sheet. A visibly default zero must be explicitly saved if zero is correct.
4. Select **Recheck sheet and sources** in Pending Rolls or **Recheck Cold request** in the sheet roller. This changes only unrolled request metadata and audit history. It preserves request/parent IDs, saved original/pushed Survival, camp D66, Foraging outcomes, encounter decisions and already committed costs.
5. Review Saved dice history. Link an existing compatible Endurance result with the reviewed action; inspect any incompatibility explanation. A new roll is appropriate only when there is no compatible saved result and no ambiguous pending save receipt.
6. If necessary, the actual Table GM authorizes the current roll's blanket/situational adjustment in Roll Modifiers. Stage the resulting verified pool, roll, and make any legal Push/Keep decision. Repeat independently for all affected characters.
7. Resolve any remaining C obligations, including actual warmth after failed Cold and the existing explicit encounter disposition. Use the normal natural-language completion or Complete Quarter-Day control. Night begins only when the completion receipt commits.

No SQL migration is required. The new request field has a backward-compatible empty-array default; the new card run ID is optional for historical records. Installing code does not rewrite saved requests. The existing upgrade command remains additive/idempotent and does not reconcile requests or advance time. Reset compatibility remains C's existing adapter; no new schema version is introduced.

## Exact Windows instructions

Stop the server with Ctrl+C. In PowerShell, replace both example paths with your existing locations:

```powershell
$Checkout = 'C:\path\to\Forbidden-Lands'
$Profile = 'C:\path\to\phase7-development'
Set-Location $Checkout
git status --short
git switch feature/phase-7-narrative-gm
git pull --ff-only origin feature/phase-7-narrative-gm
Set-Location (Join-Path $Checkout 'ravenland')
npm ci
$Backup = "$Profile-backup-before-7c1-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
npm run phase7:backup -- --directory $Profile --output $Backup --quiesced
npm run phase7:upgrade -- --directory $Profile
npm run dev:phase7 -- --directory $Profile --port 3000
```

Preserve local edits reported by `git status`. Stop on a failed command; do not delete/reset the profile to bypass an error. Use http://127.0.0.1:3000 and Ctrl+F5. The backup must succeed before profile upgrade. Do not run `phase7:setup` or Reset Test Quarter to recover this Evening.

## Validation and scope

Validation passes **92 Phase 7 tests** (including **8 focused C.1 cases**), **608 general regressions**, **289 original-PDF tests**, and TypeScript verification. Five Chromium suites pass: C.1 Cold recovery, C completion, B persistent rolls, familiar interface and hosted authorization. The optimized Next.js production build also passes. The exact pushed commit is in the completion message. Focused coverage includes null-to-rollable reconciliation, missing actual fields, four different Endurance ratings, original/Push faces, exactly-once damage/WP, actual blanket Skill/Gear classifications, unauthorized/mismatched pools, reviewed unlinked and pushed recovery, injected database rollback, stale revisions, receipt replay and one Evening-to-Night completion.

- [Cold Push on mobile](phase7-0c1-screenshots/phase7c1-cold-push-mobile.png)
- [Completed Evening after four Cold checks](phase7-0c1-screenshots/phase7c1-cold-complete-desktop.png)

The controlled browser SDK transport makes one transition narration request, zero per-Cold AI requests and zero paid OpenAI calls. It verifies actual HTTP responses, database receipts, sidebar, Journal, refresh and restart. Live-provider prose quality is outside this controlled test.

This patch does not implement encounter scenes, travel, new combat or general automatic equipment-stat adjudication. Protective Gear Dice still preserve the shared roller's `gearDamageManual` record when the generic item lacks a modeled durability statistic; this does not silently repair damaged protection or invent permanent item statistics. Repeated exposure intervals, unknown skill ratings and incompatible historical dice remain explicit requirements.

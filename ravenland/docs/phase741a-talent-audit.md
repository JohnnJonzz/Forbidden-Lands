# Phase 7.4.1a — Preimplementation audit

Audit before implementation, baseline `98549bb`, branch `feature/phase-7-narrative-gm`.

- Talents/ranks are existing character-sheet `talents[]` records; profession/kin are canonical character/sheet fields. Willpower is `sheet.willpower`, validated and projected through `sheetFor/applySheet`. No second resource store is needed.
- Existing dice cards preserve `original`, final `result`, Push consequences and `phase7.revision`. `executeRoll` uses SQLite transactions and `phase7_roll_commands` for authenticated idempotency. The sheet bridge already restores saved results, transports Push and attaches canonical UUIDs. Reuse those structures and the command ledger.
- Legacy `forestIntervention/derivePool` exists, but simplified mode disables procedural talent commands and the legacy code incorrectly requires Druid. The actual Handbook places Path of the Forest under Hunter. Correct that narrow ownership error; do not enable old activity controllers.
- Journey cards already have segment/step/from/target bindings. `prepareJourney` currently checks raw successes only and consumes failed navigation immediately when attached. An unconsumed bound failure can receive a talent before attachment; an already committed mishap or moved receipt cannot be rewritten.
- Attachments resolve real UUID data but currently omit talent effects. Add a small optional, server-authored effect record on the existing card and compute an effective outcome; never rewrite raw faces/totals or accept a chat force-success flag.
- Existing narration guard only catches a short list of past-tense phrases while `intent.after` is absent. It misses “you reach Q32,” “the group arrives,” prospective arrival language, and mismatches after partial/previous movement. Supply an explicit committed/pending snapshot every turn and strengthen the existing validation; no second narration request.
- Existing Pride is a sheet description and ordinary artifact-D12 roller, not verified once-per-game-session use/cooldown accounting. Existing AI session IDs exist, but development test-run IDs are not game sessions and neither currently establishes the required Pride-use/cooldown lifecycle. True Grit needs repeated Push history and verified repeated-consequence semantics; the existing engine intentionally supports one Push. Mounted escape needs existing mounted combat evidence and escape restrictions. These secondary mechanics must not be approximated by an automatic-success toggle or a second subsystem.

## Original rules checked privately

Read the actual fifth-printing Handbook: Hunter talents p. 66, Peddler talents pp. 68–69, kin talents pp. 62–63, Rider p. 70, Pride pp. 34/50–51, Supply p. 179 and gear tables. Source bodies/PDFs remain private. Runtime eligibility must also verify indexed original evidence and scoped house-rule precedence.

| Ability | Verified behavior |
| --- | --- |
| Path of the Forest 1 | **Hunter**, Forage/Hunt/Lead the Way, 1 WP automatic success; explicitly usable after a failed roll, including a final pushed failure. General Pathfinder is different. |
| Path of the Forest 2 | Hunter, cold endurance, 1 WP; rolling first and spending after failure is allowed. Must have a real cold context. |
| Path of Words 2 | Peddler, Manipulation specifically to make an NPC believe a statement, 1 WP; after failure allowed. Does not confer knowledge or impossible compliance. |
| Path of Treasure 2 | Peddler, settlement Supply availability, Uncommon 1 WP / Rare 2 WP; after failure allowed. **Supply is a single D6 availability roll**, not an ordinary skill-success pool. No automatic item/quantity/inventory grant. |
| Nocturnal | Goblin, Stealth (displayed Sneak) in established dark/dim conditions; each WP adds one success, may spend after seeing the roll. Preserve rolled successes and banes separately. |
| True Grit | Dwarf, each WP permits an additional Push; not automatic success. |
| Pride | Relevant Pride after a failed skill roll, extra actual D12, no WP, once per game session; no later Push, failed Pride erased and one full session without it. |
| Path of the Plains 2 | Rider **while mounted**, 1 WP automatic combat escape; all other escape restrictions still apply. |

## Implementation boundary

One inline optional Apply Talent selector on the existing result. Authenticated option lookup and transaction use existing card/resource/receipt stores. Situational eligibility comes from the existing GM roll request, known NPC/settlement records, current scene and original item rows; never an editable sheet label or player claim alone. Small validated context metadata in the same normal narration response can identify already established circumstances without a second AI call or new approval stage. Unknown rarity/lighting/cold/target means the corresponding option is absent.

No upgrade-time action, WP spend, rebinding or historical replay. Report whether the inaccessible Windows Q34 roll is legally recoverable only after inspecting that actual profile; tests cannot establish its live consumption state.

Implementation, supported/deferred matrix, transaction details, test results and Windows/live-recovery instructions: [hotfix report](phase741a-talents-and-narration.md).

# Active engineering checkpoint

Task: Verify Enhanced Zombie Apocalypse through native Firefight authoring and gameplay.
Status: automated acceptance incomplete
Starting revision: Spark 79081cdf.
Latest verified revision: Private MCC13 b482f817 and mode a9fc75d5. Forerunner f0b51b57 verified first-wave combat, defeat, timeout and restart.
Next action: Verify wave 2, team score and victory with two independent players on the exact enhanced map. Diagnose the original pistol's remaining native namespace rewrite before changing the loadout.

## Acceptance

Deliver a private campaign-scenario version with real Zombie Apocalypse actors and native HaloScript waves. Check editing, Undo/Redo, Save/reopen, native export/readback and gameplay in Forerunner. Keep the original legacy carriers in the preserved original map.

## Verified milestones

- The existing Zombie preset used the original Standard actor and 62 native dependencies from a203742e. Desktop editing, history, Save/reopen and H1A export passed. Two compiled encounters contain one and two actors and zero carrier vehicle placements.
- The preserved modes use different existing routes. The enhanced map uses Firefight → Authored Encounter with the runtime wave director disabled. The original map keeps its legacy weapon-driven behavior.
- Original-pistol extraction passed dependency checks on 227 files with the pinned MCC sound bank. The extracted melee effect is included.
- A focused browser check passed source-weapon selection, Undo/Redo and Save. Enemy and weapon import controls are separate so a kit loadout can be used independently.

## Changed work

- Firefight UI, source import selection, and feature guidance use existing creator history and native import. The scoped MCC extractor recovers omitted embedded dependencies before revalidating the full graph.
- The existing Firefight desktop harness and Zombie native diagnostic verify the authored map and portable weapon extraction. The existing ledgers, Zombie evidence and Forerunner contract carry the private handoff.

## Failures and blockers

- Invader refuses the original pistol's melee effect during the full namespaced import. A stock kit pistol was used in the private test arena.
- Original-map layout authoring, second-wave combat and victory on this enhanced candidate, and exact two-peer gameplay remain open. Authored multi-life, dynamic scaling and resupply overrides remain constrained by the current validator.
- The core unit-test binary is blocked by seven pre-existing test fixtures missing trigger_volumes. The real native example and desktop compiler provide focused evidence.

## Operations and safe checkpoint

The map, mode and readbacks are in D:/Spark Private Playtests. No release promotion or runtime rebuild. Original cache resources and the Timberline handoff retain their identities.

## Deferred requests

Review the remaining Firefight, Zombie Apocalypse and MegaWorld gates in the existing master ledger.

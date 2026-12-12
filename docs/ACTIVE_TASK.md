# Active engineering checkpoint

Task: Complete MegaWorld Extraction authoring on the accepted private cache.
Status: implementation incomplete
Starting revision: Spark 6b779644, Forerunner 181691b9ea.
Latest verified revision: Private MCC13 5b08b14d and mode 492521c5. Two-peer LAN passed UNSC loss and redeployment, and a clean run passed occupied insertion, the visible defender objective, evacuation, banking, debrief and gear reissue. Forerunner bf40d30de1 records the shorter briefing displaying in the native map picker.
Next action: On 9ac3ef89 / 68c2922f, continue from the verified four court controls and landed Squad 02 spawn. Complete a surviving clear, recall, Spirit bank and reissue. Separate vehicle work needs the Carousel shelf transition, Death Island full-width landing and occupied Ice Fields Warthog. The rebaked tunnel awaits resident renderer checks.

## Acceptance

Terminal bases rest on the native collision floor and are reachable from their intended faction routes. Demonstrate deployment, visible objectives, evacuation, banking, report, redeployment and persistence on exact cache/runtime revisions.

## Verified milestones

- Combined 9772d4b5 passed the UNSC landed objective and ordinary disembark in two-peer LAN. Covenant Bank and Gear worked but vacant Squad 02 patrol attacked the court. Private 9ac3ef89 / 68c2922f moves only that patrol to the surveyed west route, with native BSP and script readback matched. The sheltered live replay passed all four court controls, Squad 02 claim, occupied Spirit insertion, full-health disembark and landed defender spawn. It also reproduced the loss/abort/report path and accepted the same player’s normal redeployment. Covenant successful settlement and reissue remain open.

- Private b2b5adf2 / 375464e6 recompiles the Ice Fields tunnel lighting with the same native BSP, collision and switches. The regenerated bitmap changes the cache hash. Forerunner has the paired handoff and older OpenGL acceptance remains scoped separately.

- Private 9772d4b5 / 7c90faf5 merges the previously accepted Spirit home points and boulder after proving exact Ice Fields ground and tag parity. The standalone aircraft replay remains distinct from integrated gameplay.

- Private 0e403e01 / 88e4321a compiles both native squads and the isolated Spirit objective. Invader preserved all 14 BSPs, 26 switches, tag order and aircraft commands. Native readback confirms both landed arrival gates. Integrated live acceptance is pending.

- Private d14d8e57 / 6b466e63 seats all four Covenant controls on the lower native apron. Native support passed at 182 court samples, all nine moved starts, one additional eligible start and the sampled Spirit exit approach. The ambient Timberland patrol now uses a separate supported route.

- Private 878c4fab / eef6a771 changes only the UNSC insertion volume and CRC. It excludes the measured on-foot walk and retains the accepted aircraft and passenger landing samples. Native integrity passed and Forerunner received the exact pair for gameplay.

- Current native readback found no support at Covenant Gear Bank, one shelf-edge squad selector, and clearance of about 0.24 and 0.20 world units under the two aircraft-call controls.
- Installed UNSC Squad 01 must enter extraction_pelican_zone through the Pelican operation and clear gs_timberline_defenders before native readiness. Covenant Squad 02 has a selector and no corresponding authored readiness mission.
- Forerunner already verified the private ground bank-to-report loop on fcfe9d44 and supply delivery on dde3710e. Its current-map replay reached UNSC Deploy, Pelican boarding, touchdown and native disembarkation. The attempt stopped at the authored objective gate.

## Changed work

- crates/spark-core/examples/inspect.rs
- scripts/megaworld-compact-clearance.mjs and scripts/megaworld-export-airlift-mission.mjs
- docs/fixtures/megaworld-infinity-regional-repair.json
- src/creatorStudio.test.ts
- docs/ACTIVE_TASK.md, docs/MASTER_FEATURE_LEDGER.md and docs/RUNTIME_INTEGRATION_20261107.md

## Failures and blockers

Native recompilation and readback preserved all 14 BSPs and passed the CRC, stubs, external tags and protection checks. The aircraft controls retain their original zero region masks and passed independent floor and trigger checks. Earlier upper Covenant routes dropped players to the lower floor. Live testing on 9772d4b5 reached the lower Bank and Gear, but the nearby vacant Squad 02 patrol made the court unsafe before Squad Selection and Deploy. The west-side cover survey and patrol rebuild passed. Forerunner received the exact protected test revision. Timberland regional patrol starts are separated on the compiled candidate. The integrated landed-arrival and bank-and-reissue passes remain open. The native map picker clipped the original briefing and displayed the shorter text in full.

## Operations and safe checkpoint

Use the bounded Spark QA build and existing D:/Spark Private Playtests handoff. The current batch uses a read-only collision survey and a staged exact-cache insertion volume edit. Follow the existing Forerunner integration contract. Preserve installed Latest, sealed release maps and untouched BSP/script content.

## Deferred requests

Prior VR physical acceptance and native Forge Live Link remain in the master ledger and preceding Git checkpoint.

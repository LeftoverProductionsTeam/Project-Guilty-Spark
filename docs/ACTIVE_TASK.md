# Active engineering checkpoint

Task: Complete MegaWorld Extraction authoring on the accepted private cache.
Status: implementation incomplete
Starting revision: Spark b6550e0e, Forerunner 06b7234dc0.
Latest verified revision: Private MCC13 5b08b14d and mode 492521c5. Two-peer LAN passed UNSC loss and redeployment, and a clean run passed occupied insertion, the visible defender objective, evacuation, banking, debrief and gear reissue. Forerunner bf40d30de1 records the shorter briefing displaying in the native map picker.
Next action: Survey continuous Covenant floor and independent patrol starts and build the native Squad 02 mission. Forerunner is replaying the isolated insertion repair.

## Acceptance

Terminal bases rest on the native collision floor and are reachable from their intended faction routes. Demonstrate deployment, visible objectives, evacuation, banking, report, redeployment and persistence on exact cache/runtime revisions.

## Verified milestones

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

Native recompilation and readback preserved all 14 BSPs and passed the CRC, stubs, external tags and protection checks. The aircraft controls retain their original zero region masks and passed independent floor and trigger checks. The direct east approach from the western Covenant spawn and the direct south approach from the central spawn both dropped to Z -15.650. The 0.2-unit floor survey found an upper detour from the western spawn only. Ordinary Use and the separate southern apron route still need live verification. The Timberland regional draw can spawn an ambient patrol at the same two points as the authored defenders. Both pairs appeared on the clean run. Separating the patrol routes remains open. The native map picker clipped the original briefing and displayed the shorter text in full.

## Operations and safe checkpoint

Use the bounded Spark QA build and existing D:/Spark Private Playtests handoff. The current batch uses a read-only collision survey and a staged exact-cache insertion volume edit. Follow the existing Forerunner integration contract. Preserve installed Latest, sealed release maps and untouched BSP/script content.

## Deferred requests

Prior VR physical acceptance and native Forge Live Link remain in the master ledger and preceding Git checkpoint.

# Active engineering checkpoint

Task: Ground MegaWorld Extraction terminals and verify the complete authored run.
Status: implementation incomplete
Starting revision: Spark b6550e0e, Forerunner 06b7234dc0.
Latest verified revision: Private MCC13 5b08b14d and mode 492521c5 with native UNSC defense waypoint. On the parent e135dc08 and a55bb81f, both LAN peers loaded and the UNSC guest reached and used native target 386.
Next action: Complete successful recall and settlement on 5b08b14d with a surviving UNSC crew. Verify the Covenant south-rim detour and native terminal use.

## Acceptance

Terminal bases rest on the native collision floor and are reachable from their intended faction routes. Demonstrate deployment, visible objectives, evacuation, banking, report, redeployment and persistence on exact cache/runtime revisions.

## Verified milestones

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

The initial repair exposed unmasked native aircraft controls. Their zero mask is intentionally retained and the physical support and trigger are validated independently. Native HaloScript compilation passed for the UNSC defender waypoint. The full private build passed recompilation, native flags and scripts readback, all 14 structure BSP hash checks, ordered tags, and zero CRC, stubs, external tags and protection. LAN on 5b08b14d verified the corrected defender waypoint, Pelican insertion and disembarkation, the loss notice, report hint and another accepted Deploy. The focused Creator Studio regression and TypeScript passed. The subsequent native attempt killed both defenders and reached OBJECTIVES COMPLETE. The player was incapacitated before evacuation. Successful recall and settlement remain open. The direct east Covenant approach dropped to Z -15.650. A native 0.2-unit survey found a connected upper-floor detour via the west strip and south rim. Ordinary Use from that route is open. This approach is separate from the southern apron return.

## Operations and safe checkpoint

Use the bounded Spark QA build and existing D:/Spark Private Playtests handoff. Follow the existing Forerunner integration contract. Preserve installed Latest, sealed release maps and untouched BSP/script content.

## Deferred requests

Prior VR physical acceptance and native Forge Live Link remain in the master ledger and preceding Git checkpoint.

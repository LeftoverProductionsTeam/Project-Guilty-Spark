# Active engineering checkpoint

Task: Ground MegaWorld Extraction terminals and verify the complete authored run.
Status: implementation incomplete
Starting revision: Spark b6550e0e, Forerunner 06b7234dc0.
Latest verified revision: Private MCC13 e135dc08 and mode a55bb81f, with four grounded terminal footprints and two aligned Covenant waypoints. Installed parent remains 0b07627d and 0e360646.
Next action: Finish the private Forerunner terminal checks on e135dc08, then exercise the live defender objective, release, banking, debrief and redeployment.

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
- docs/ACTIVE_TASK.md, docs/MASTER_FEATURE_LEDGER.md and docs/RUNTIME_INTEGRATION_20261107.md

## Failures and blockers

The initial repair exposed unmasked native aircraft controls. Their zero mask is intentionally retained and the physical support and trigger are validated independently. Native HaloScript compilation passed for the UNSC defender waypoint. The versioned map build and paired gameplay acceptance are still in progress.

## Operations and safe checkpoint

Use the bounded Spark QA build and existing D:/Spark Private Playtests handoff. Follow the existing Forerunner integration contract. Preserve installed Latest, sealed release maps and untouched BSP/script content.

## Deferred requests

Prior VR physical acceptance and native Forge Live Link remain in the master ledger and preceding Git checkpoint.

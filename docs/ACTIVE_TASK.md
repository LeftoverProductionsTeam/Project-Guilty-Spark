# Active engineering checkpoint

Task: MegaWorld vehicle clearance and native creator workflows
Status: implementation incomplete
Starting revision: Spark 9546c0d8, Forerunner f9d1c20413
Latest verified revision: Spark b8f6716b, Forerunner 7b590e3223. Private Ice Fields forward exit passed with driver seated. No release change.
Next action: Use Forerunner contact evidence for lower Carousel on 1031ad4e and the Death Island outer lanes on 2b03f012. Continue the sheltered Spirit recall clearance separately on the original gameplay pair.

## Acceptance
Require occupied game evidence in each lane and direction. Keep the accepted UNSC loop, Covenant court, original maps and approved releases intact. No traversal controls in production.

## Verified milestones
- Forerunner e812f33d5a verified the relit b2b5adf2 on Classic D3D11 and Vulkan. 5a900d5a61 recorded four transfers on 02bf8568 via upper Carousel, then 7b590e3223 verified the repaired switch 20 and drive-out on 1031ad4e under forward input.
- Lower diagonal 8d05c864 has native solid and render readback. Death Island 2b03f012 passed 24.509% peak, 8/8 switch floors, 2,032 center samples each way and 36,576 lateral checks plus 234 and 288 on the landings. HCEEK nearly coplanar warning retained. Use the updated cache instead of c4484a32.
- Rust bsp_ filter 167 passed, 10 ignored. TypeScript passed. Browser fixtures verified Construction preview, failure and recovery, Apply and Save, crossing filters and actual camera target on rejection. Controls wrap at 800 and share a row at 1280, 1920, 2560 and 3440 with zero measured overflow. Browser warnings for synchronous unmount and THREE.Clock remain. No desktop release rebuilt.
- Forerunner a9f1679462 confirmed Squad 02 objective and readiness on 9ac3ef89. The accepted UNSC and sheltered controls were unchanged.

## Changed work
- crates/spark-core/src/bsp_assembly.rs, crates/spark-core/src/bsp_clearance.rs, docs/fixtures/megaworld-death-island-grade.json
- scripts/megaworld-sidewinder-deck.mjs, scripts/megaworld-compact-clearance.mjs, docs/fixtures/megaworld-carousel-deck.json
- src/components/BspAssembly.tsx, src/components/World.tsx, src/bspAssembly.css, src/workspacePanels.css, tests/ui/native-contract.spec.ts
- docs/ACTIVE_TASK.md, docs/MASTER_FEATURE_LEDGER.md, docs/MEGAWORLD_SEAM_ROUTES_20261108.md, docs/RUNTIME_INTEGRATION_20261107.md

## Failures and blockers
Private exit and island caches handed to Forerunner. Lower diagonal, full forward drive, remote replication and occupied island lane acceptance remain separate. Exit host.log lacks the loaded-name event for automatic paired review. Forerunner was asked to retain it. Spirit recall command 3 contacts faces 362, 514, 3461 and the pine. Occupied evacuation, bank and reissue remain open.

## Operations and safe checkpoint
Exact hashes and readback are in the seam report and D:/Spark Private Playtests. Bounded QA workspaces retired. No changes to Latest, sealed preview, originals or installed maps. Local master only.

## Deferred requests
Remaining visual authoring, widescreen and full creator acceptance continue under the existing ledger. No phase closure.

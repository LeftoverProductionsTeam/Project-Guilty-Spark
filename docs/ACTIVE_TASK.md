# Active engineering checkpoint

Task: Occupied MegaWorld clearance and shared VR campaign authoring
Status: automated acceptance incomplete
Starting revision: Spark c72aaa21 following ef8c9a98
Latest verified revision: 515db58b, fe698909 and e31fc4d1 on local master. Exact private cache identities and scope in RUNTIME_INTEGRATION_20261107.md.
Next action: Forerunner to replay 1ac5d8f3 / 8404d519 side descent and toe ascent, Death Island shoulders and e7338708 / 0039f561 repeat release. Collect occupied road and repeat flight receipts before integration. Keep production scenario and rules, excluding every private driver or fixed pool override.

## Acceptance
Same pilot and occupied crew complete repeat deployment and release. Require a full occupied lower diagonal return and Death Island center and shoulder crossings in both directions. For campaigns, share validation and history and keep headset and peer evidence separate.

## Verified milestones
- Spirit e7338708 / 0039f561 deploy follows the landed recall path. Invader and 11-mass native BSP sweep passed. Death Island control 504a21e4 retained 2b03f012 geometry. Forerunner received the identities.
- On 1031ad4e the occupied vehicle crossed 11 to 10 and 10 to 3, then lodged against scenery 1005, 536 and BSP 3 face 1. Rebuilt lower support and shifted the two debris pieces on the same floor. Invader readback, six upper vertices, 14 BSPs, 14 lightmaps, 26 switches and rules passed on 1ac5d8f3.
- Death Island 504a21e4 regional LAN passed center round trip 0→3→4→3→0, same guest Warthog seat throughout 235 samples. First session omitted regional negotiation. Outer lanes remain open.
- CE source recovered from the private 85ece60a campaign with Invader and separate Blood Gulch boulder tree. Reviewed H1A authoring target, Save/reopen, CE build, native geometry and script readback, local rendered mission progression and Marine/boulder inspection passed for vr_approach.map 6a61d147. QA source is temporary, user defaults unchanged.
- TypeScript and focused grouped-start Rust test passed. Three browser workflows covered desktop and simulated VR campaign starts, actor placement, overlap prevention, squad activation, shared history, Save, mission and Build request. Campaign setup selected invader-ce with separate CE review. Map profiles stayed independent. The encounter form fit 800, 1280, 1920, 2560 and 3440 CSS pixels. Synthetic IPC and native snapshot tests remain separate.

## Changed work
- 515db58b · scripts/megaworld-compact-clearance.mjs, crates/spark-core/src/bsp_clearance.rs, docs/RUNTIME_INTEGRATION_20261107.md
- fe698909 · crates/spark-core/examples/qa_bsp_workshop.rs, crates/spark-core/src/quickforge.rs, crates/spark-core/tests/quickforge.rs, src/components/CampaignEncounters.tsx, src/components/ImmersiveMapEditor.tsx, src/components/QuickForge.tsx, src/forge.css, tests/ui/native-contract.spec.ts, docs/MASTER_FEATURE_LEDGER.md, docs/RUNTIME_INTEGRATION_20261107.md
- e31fc4d1 · src/components/BuildTargets.tsx, src/components/QuickForge.tsx, tests/ui/native-contract.spec.ts
- scripts/megaworld-sidewinder-deck.mjs, docs/RUNTIME_INTEGRATION_20261107.md, docs/ACTIVE_TASK.md

## Failures and blockers
First control started opposite the objective. Revised the template's four starts and checked two start positions in native gameplay. Corrected a resized test tile's center before the final cache. Tracked headset, peer, first-run source setup and packaged app acceptance remain open. Advanced animation, materials, Live Link and actor donor inclusion still use desktop. Three.js clock and immersive resize warnings remain.

## Operations and safe checkpoint
Only private handoffs outside the source tree. Both superseded campaign scratch controls retired by exact hashes. Native campaign, deck and browser workspaces disposed. No original asset, installation, Latest, Previous, sealed preview or remote changes.

## Deferred requests
Keep all unaccepted items in the existing ledger. No combined candidate before repeat and lane evidence.

# Active engineering checkpoint

Task: In-game HUD editing acceptance and historical requirement reconciliation.
Status: implementation incomplete
Starting revision: c4859bcf
Latest verified revision: c4859bcf. Exact Windows HUD application SHA-256 8cf61cdd44fe40b8ee4bf7e6adf4212fdd0103e35025ea2da25e72eb323aceae.
Next action: Compare the existing HUD reference preview with Forerunner’s native meter and color composition. Use the verified native duplicate route as a regression check.

## Acceptance

Verify original bitmap layers, resolution and aspect previews, HUD edits and history, Save and reopening, reviewed structure, native compile and in-game playback. Threshold, meter, font, zoom and multiplayer behavior need their own native evidence.

## Verified milestones

Windows x64 preview.6 on a92931b1 passed all nine release gates. The prior checkpoint in cf7ac90a records native creator, install and release evidence. Latest remains d2397b8ee182a7b660f254ec4d63d8b809cd3307207ecee8cc6c4826cafe7def.
- Native Windows HUD check drew seven source layers. 640 × 480 composite had 3,470 visible pixels versus 266 for the selected layer. Selected artwork remained visible at 1280 × 720. Shield X changed from −7 to 3 and survived Undo, Redo, Save and reopen. Receipt: GuiltySpark-HudAcceptance-39aca70c-4d4/acceptance.json in Windows temp.
- Isolated Invader compile reproduced shield X = 3 and appended one pistol static element, then validated the checksum and re-extracted both edits. CE609 cache hash 6ebd1d391c22f889201754b1f51650a0f4a186c323c4f557cbee99eb947bba63. The three known CE recovery tags matched all before and after hashes. Receipt: GuiltySpark-HudNative-e994b9f9-b59/hud-native-readback.json.
- Browser selected-row/history test and TypeScript passed. The 475-ID generator check retains all final classifications.
- Forerunner 999178dd ran the exact compiled cache in an isolated local CE Slayer match with OpenCE protocol and a virtual controller. Local player simulation and offline OpenGL captures passed. Frame 00450 SHA-256 361d222867a11d4ee9f46c45f02111f7690113553c3fb172fd167804a94d5b0f visibly includes HUD corners, reticle, motion tracker and score prompt. Receipt and frames: GuiltySpark-HudNative-7a9efa3d-49d in Windows temp. Original map and runtime inputs matched their hashes.

- The native Windows retry ran the actual Duplicate element control, Preview, Accept, Restore, reapply, Save, reopen and Build CE working tag edits. Spark independently recovered the two static elements and compared all six native pistol HUD arrays. Source and recovered tag matched SHA-256 9bd0e2c2ee7c55685379a4a018a33125fafc30f84aaab6e36c64f348a3126432. Parent b4eebe29 and working output a4d6c156 are preserved as hashes. Receipt: GuiltySpark-HudSource-816a3721-39e/acceptance.json in Windows temp.

## Changed work

Selected HUD array elements open the existing reviewed native duplicate tools. HUD view preferences use shorter keys and read compatible previous values.

- Current follow-through: scripts/test-workspace-lifecycle-native.mjs covers the source rebuild. The existing ledger records and docs/SMART_EDIT_WORKFLOWS.md now point to the verified path. Four historical evidence links target their preserved Git revision.
- Prior editor code: src/components/HudEditor.tsx, src/components/Tags.tsx, src/components/NativeTagOperations.tsx, src/nativeHud.ts.
- Prior focused checks: scripts/test-workspace-lifecycle-native.mjs, tests/ui/native-contract.spec.ts.
- Records: docs/ACTIVE_TASK.md, docs/MASTER_FEATURE_LEDGER.md, docs/MASTER_FEATURE_LEDGER.csv, docs/DIRECTIVE_LEDGER.md and both source manifests.

## Failures and blockers

The baseline on Latest c280a309d drew seven original unit HUD bitmap layers on owned Blood Gulch. Selecting one layer failed because the preference key exceeded the map session write limit. Baseline receipt in the Windows temp directory at GuiltySpark-HudAcceptance-6ad42bbb8c49.

## Operations and safe checkpoint

Local master. The HUD source acceptance used isolated copies, the existing storage wrapper and exactly the three reviewed stock CE source corrections. Spark’s structural accept/build route passed for one append-only pistol HUD edit. General insertion and removal, stateful meter/flash/tint/font/zoom composition, resolution parity with the game, physical input and other editions remain open.

## Deferred requests

Existing owner deferrals in the directive ledger remain in effect. Stock MCC gameplay in Forerunner still requires its matching sound bank. Live peer invitations, clean-machine upgrades, Linux and Apple Silicon remain independent open gates.
